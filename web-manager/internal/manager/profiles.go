package manager

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"strings"
	"time"
	"unicode/utf8"
)

// Only the root-owned catalog contains URLs. state.json remains authoritative
// for the active provider, including after a rolled-back update or an old client write.
type profile struct {
	Name     string
	URL      string
	Selected string
}

func (p profile) id() string {
	sum := sha256.Sum256([]byte(p.URL))
	return hex.EncodeToString(sum[:16])
}

type ProfileInfo struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Active bool   `json:"active"`
}

func (m *Manager) catalog(s State) ([]profile, error) {
	var entries []profile
	data, err := readBounded(m.webPath("profiles.json"), 1<<20)
	if !os.IsNotExist(err) && (err != nil || strictJSON(data, &entries) != nil) {
		return nil, fail("storage_failed")
	}
	if s.SubscriptionURL != "" {
		for i, p := range entries {
			if p.URL == s.SubscriptionURL {
				entries[i].Selected = s.SelectedID
				return entries, nil
			}
		}
		entries = append(entries, profile{"默认订阅", s.SubscriptionURL, s.SelectedID})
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
		out = append(out, ProfileInfo{p.id(), p.Name, p.URL == s.SubscriptionURL})
	}
	return out, nil
}

func validProfileRequest(r Request) bool {
	if r.Enabled != nil {
		return false
	}
	switch r.Action {
	case "profile-add":
		_, err := subscriptionURL(r.URL)
		return err == nil && strings.TrimSpace(r.ID) != "" && utf8.RuneCountInString(r.ID) <= 40 && !strings.ContainsAny(r.ID, "\n\r\x00") && !strings.Contains(r.ID, "://")
	case "profile-use", "profile-remove":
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
			if p.URL == r.URL || p.Name == name {
				return fail("duplicate_profile")
			}
		}
		entries = append(entries, profile{name, r.URL, "Auto"})
		return save()
	}
	for i, p := range entries {
		if p.id() != r.ID {
			continue
		}
		if r.Action == "profile-remove" {
			if p.URL == s.SubscriptionURL {
				return fail("invalid_request")
			}
			entries = append(entries[:i], entries[i+1:]...)
			return save()
		}
		// Remember the outgoing selection before the independent provider transaction.
		if e = save(); e != nil {
			return e
		}
		if p.URL != s.SubscriptionURL {
			s.SelectedID = p.Selected
			if s.SelectedID == "" {
				s.SelectedID = "Auto"
			}
		}
		e = m.update(ctx, p.URL, s)
		m.record("subscription", p.Name, "", e)
		return e
	}
	return fail("invalid_request")
}

type Event struct {
	At   string `json:"at"`
	Kind string `json:"kind"`
	From string `json:"from"`
	To   string `json:"to,omitempty"`
	Code string `json:"code,omitempty"`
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
	event := Event{At: m.Now().UTC().Format(time.RFC3339), Kind: kind, From: clip(from), To: clip(to)}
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
