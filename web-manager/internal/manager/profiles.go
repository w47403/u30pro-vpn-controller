package manager

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/url"
	"os"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"u30pro/webmanager/internal/subscription"
)

// Only the root-owned catalog contains URLs. state.json remains authoritative
// for the active provider, including after a rolled-back update or an old client write.
type profile struct {
	Name     string
	URL      string
	Selected string
	Count    int      `json:",omitempty"`
	Checked  string   `json:",omitempty"`
	Pending  *profile `json:",omitempty"`
}

func (p profile) id() string {
	sum := sha256.Sum256([]byte(p.URL))
	return hex.EncodeToString(sum[:16])
}

type ProfileEdit struct {
	Name     string `json:"name"`
	Revision string `json:"revision"`
}
type ProfileInfo struct {
	Revision string `json:"revision"`
	Host     string `json:"host"`
	Count    int    `json:"count"`
	Checked  string `json:"checked"`
	ID       string `json:"id"`
	Name     string `json:"name"`
	Active   bool   `json:"active"`
}

func (m *Manager) catalog(s State) ([]profile, error) {
	var entries []profile
	data, err := readBounded(m.webPath("profiles.json"), 1<<20)
	if !os.IsNotExist(err) && (err != nil || strictJSON(data, &entries) != nil) {
		return nil, fail("storage_failed")
	}
	// The provider transaction commits state.json. Resolve interrupted active
	// edits from that same decision before exposing or writing the catalog.
	for i, p := range entries {
		if p.Pending != nil && p.Pending.URL == s.SubscriptionURL {
			entries[i] = *p.Pending
		}
		entries[i].Pending = nil
	}
	if s.SubscriptionURL != "" {
		for i, p := range entries {
			if p.URL == s.SubscriptionURL {
				entries[i].Selected = s.SelectedID
				entries[i].Count = len(s.Nodes)
				entries[i].Checked = s.UpdatedAt
				return entries, nil
			}
		}
		entries = append(entries, profile{Name: "默认订阅", URL: s.SubscriptionURL, Selected: s.SelectedID, Count: len(s.Nodes), Checked: s.UpdatedAt})
	}
	return entries, nil
}

func (m *Manager) Profiles() ([]ProfileInfo, error) {
	s, err := m.readState()
	if err != nil {
		return nil, err
	}
	entries, err := m.catalog(s)
	if err != nil {
		return nil, err
	}
	out := []ProfileInfo{}
	for _, p := range entries {
		host := ""
		if u, err := url.Parse(p.URL); err == nil {
			host = u.Host
		}
		out = append(out, ProfileInfo{ID: p.id(), Name: p.Name, Active: p.URL == s.SubscriptionURL, Host: host, Count: p.Count, Checked: p.Checked, Revision: p.revision(s)})
	}
	return out, nil
}

func (p profile) revision(s State) string {
	active := "inactive"
	if p.URL == s.SubscriptionURL {
		active = "active"
	}
	return digest([]byte(p.id() + "\x00" + active + "\x00" + p.Name))
}
func validName(name string) bool {
	return strings.TrimSpace(name) != "" && utf8.RuneCountInString(name) <= 40 && !strings.ContainsFunc(name, unicode.IsControl) && !strings.Contains(name, "://")
}
func validProfileRequest(r Request) bool {
	if r.Enabled != nil || r.Routes != nil || (r.Edit != nil && r.Action != "profile-edit") {
		return false
	}
	switch r.Action {
	case "profile-add":
		_, err := subscriptionURL(r.URL)
		return err == nil && validName(r.ID)
	case "profile-edit":
		if r.Edit == nil || !validName(r.Edit.Name) || !jobIDPattern.MatchString(r.ID) || len(r.Edit.Revision) != 64 {
			return false
		}
		if r.URL != "" {
			_, err := subscriptionURL(r.URL)
			return err == nil
		}
		return true
	case "profile-refresh", "profile-use", "profile-remove", "profile-check":
		return r.URL == "" && jobIDPattern.MatchString(r.ID)
	}
	return false
}

func (m *Manager) changeProfile(ctx context.Context, r Request, s State) error {
	if !validProfileRequest(r) {
		return fail("invalid_request")
	}
	entries, e := m.catalog(s)
	if e != nil {
		return e
	}
	save := func() error {
		b, e := json.Marshal(entries)
		if e != nil || len(b) > 1<<20 {
			return fail("storage_failed")
		}
		return atomicWrite(m.webPath("profiles.json"), b, 0600)
	}
	if r.Action == "profile-add" {
		if len(entries) >= 16 {
			return fail("profile_limit")
		}
		name := strings.TrimSpace(r.ID)
		for _, p := range entries {
			if p.URL == r.URL || strings.EqualFold(p.Name, name) {
				return fail("duplicate_profile")
			}
		}
		entries = append(entries, profile{Name: name, URL: r.URL, Selected: "Auto"})
		return save()
	}
	for i, p := range entries {
		if p.id() != r.ID {
			continue
		}
		// A stale "update current" from another page cannot turn into a switch.
		if r.Action == "profile-refresh" && p.URL != s.SubscriptionURL {
			return fail("profile_stale")
		}
		if r.Action == "profile-check" || r.Action == "profile-edit" {
			next := p
			active := p.URL == s.SubscriptionURL
			if r.Action == "profile-edit" {
				if r.Edit.Revision != p.revision(s) {
					return fail("profile_stale")
				}
				next.Name = strings.TrimSpace(r.Edit.Name)
				if r.URL != "" {
					next.URL = r.URL
				}
				for j, other := range entries {
					if i != j && (strings.EqualFold(other.Name, next.Name) || other.URL == next.URL) {
						return fail("duplicate_profile")
					}
				}
				if next.URL == p.URL {
					entries[i] = next
					return save()
				}
			} else if active {
				return fail("profile_stale")
			}
			normalized, err := m.validatedSubscription(ctx, next.URL)
			if err != nil {
				return err
			}
			next.Count = len(normalized.Nodes)
			next.Checked = m.Now().UTC().Format(time.RFC3339)
			if !active {
				entries[i] = next
				return save()
			}
			policy, err := m.Policy()
			if err != nil {
				return err
			}
			found := s.SelectedID == "Auto"
			for _, n := range normalized.Nodes {
				if n.ID == s.SelectedID {
					found = true
				}
			}
			if !found {
				err = fail("profile_exit")
				changes := nodeChanges(s.Nodes, normalized.Nodes)
				m.recordEvent(Event{Kind: "subscription", From: p.Name, Changes: &changes}, err)
				return err
			}
			entries[i].Pending = &next
			if err = save(); err != nil {
				return err
			}
			err = m.applySubscription(ctx, next.URL, s, &policy, normalized, "subscription", next.Name)
			// Never discard the staged edit if the provider transaction needs recovery.
			if err == nil {
				entries[i] = next
			} else if ErrorCode(err) == "apply_failed" || ErrorCode(err) == "invalid_node" {
				entries[i] = p
			} else {
				return err
			}
			// The pending copy is sufficient to recover if compaction fails.
			_ = save()
			return err
		}
		if r.Action == "profile-remove" {
			if p.URL == s.SubscriptionURL {
				return fail("invalid_request")
			}
			entries = append(entries[:i], entries[i+1:]...)
			return save()
		}
		if p.URL == s.SubscriptionURL {
			return m.update(ctx, "", s)
		}
		// Persist the outgoing preference only when switching subscriptions.
		if e = save(); e != nil {
			return e
		}
		s.SelectedID = p.Selected
		if s.SelectedID == "" {
			s.SelectedID = "Auto"
		}
		return m.refresh(ctx, p.URL, s, nil, "subscription", p.Name)
	}
	return fail("profile_stale")
}

type Changes struct {
	Before    int  `json:"before"`
	After     int  `json:"after"`
	Added     int  `json:"added"`
	Removed   int  `json:"removed"`
	Renamed   int  `json:"renamed"`
	Unchanged bool `json:"unchanged,omitempty"`
}

func nodeChanges(old, next []subscription.Node) Changes {
	c := Changes{Before: len(old), After: len(next)}
	names := make(map[string]string, len(old))
	for _, n := range old {
		names[n.ID] = n.Name
	}
	for _, n := range next {
		name, ok := names[n.ID]
		if !ok {
			c.Added++
		} else if name != n.Name {
			c.Renamed++
		}
		delete(names, n.ID)
	}
	c.Removed = len(names)
	return c
}

type Event struct {
	Changes *Changes `json:"changes,omitempty"`
	At      string   `json:"at"`
	Kind    string   `json:"kind"`
	From    string   `json:"from"`
	To      string   `json:"to,omitempty"`
	Code    string   `json:"code,omitempty"`
}

func (m *Manager) Events() ([]Event, error) {
	out := []Event{}
	b, e := readBounded(m.webPath("events.json"), 128<<10)
	if os.IsNotExist(e) {
		return out, nil
	}
	if e != nil || json.Unmarshal(b, &out) != nil {
		return nil, fail("storage_failed")
	}
	return out, nil
}

// Called under manager.lock. A logging failure cannot invalidate a committed switch.
func (m *Manager) record(kind, from, to string, err error) {
	m.recordEvent(Event{Kind: kind, From: from, To: to}, err)
}
func (m *Manager) recordEvent(event Event, err error) {
	history, e := m.Events()
	if e != nil {
		return
	}
	if len(history) > 39 {
		history = history[:39]
	}
	clip := func(s string) string {
		if strings.Contains(s, "://") {
			return "—"
		}
		r := []rune(s)
		if len(r) > 96 {
			return string(r[:96])
		}
		return s
	}
	event.At = m.Now().UTC().Format(time.RFC3339)
	event.From, event.To = clip(event.From), clip(event.To)
	if err != nil {
		event.Code = ErrorCode(err)
	}
	b, e := json.Marshal(append([]Event{event}, history...))
	if e == nil {
		_ = atomicWrite(m.webPath("events.json"), b, 0600)
	}
}
func (m *Manager) activeLabel() string {
	entries, _ := m.Profiles()
	for _, p := range entries {
		if p.Active {
			return p.Name
		}
	}
	return "当前订阅"
}
func nodeLabel(s State, id string) string {
	for _, n := range s.Nodes {
		if n.ID == id {
			return n.Name
		}
	}
	return "—"
}
