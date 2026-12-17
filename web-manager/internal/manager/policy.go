package manager

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"time"

	"u30pro/webmanager/internal/subscription"
)

// Groups are ordered. A manual selection outside all groups pauses failover.
type Group struct {
	Name  string   `json:"name"`
	Match []string `json:"match"`
}
type Policy struct {
	Hours    int      `json:"hours"`
	Failover bool     `json:"failover"`
	Groups   []Group  `json:"groups"`
	Block    []string `json:"block"`
}

func (p Policy) valid() bool {
	if p.Hours < 0 || p.Hours > 168 || len(p.Groups) > 64 || (p.Failover && len(p.Groups) == 0) {
		return false
	}
	seen := map[string]bool{}
	for _, g := range p.Groups {
		if strings.TrimSpace(g.Name) == "" || seen[g.Name] || len(g.Match) == 0 {
			return false
		}
		seen[g.Name] = true
		for _, word := range g.Match {
			if strings.TrimSpace(word) == "" {
				return false
			}
		}
	}
	for _, word := range p.Block {
		if strings.TrimSpace(word) == "" {
			return false
		}
	}
	return true
}

func matches(name string, words []string) bool {
	for _, w := range words {
		if strings.Contains(strings.ToLower(name), strings.ToLower(w)) {
			return true
		}
	}
	return false
}
func (p Policy) group(name string) string {
	for _, g := range p.Groups {
		if matches(name, g.Match) {
			return g.Name
		}
	}
	return ""
}
func (p Policy) groupFor(s State) string {
	if p.Failover {
		for _, n := range s.Nodes {
			if n.ID == s.SelectedID {
				return p.group(n.Name)
			}
		}
	}
	return ""
}
func (p Policy) accepts(group, id string, nodes []subscription.Node) bool {
	for _, n := range nodes {
		if n.ID == id {
			return group != "" && p.group(n.Name) == group && !matches(n.Name, p.Block)
		}
	}
	return false
}
func (m *Manager) Policy() (Policy, error) {
	var p Policy
	b, e := readBounded(m.webPath("policy.json"), 16384)
	if os.IsNotExist(e) {
		return p, nil
	}
	if e != nil || json.Unmarshal(b, &p) != nil || !p.valid() {
		return Policy{}, fail("invalid_request")
	}
	return p, nil
}
func (m *Manager) SavePolicy(p Policy) error {
	b, e := json.Marshal(p)
	if e != nil || len(b) > 16384 || !p.valid() {
		return fail("invalid_request")
	}
	unlock, e := acquireLock(m.webPath("manager.lock"), false)
	if e != nil {
		return e
	}
	defer unlock()
	return atomicWrite(m.webPath("policy.json"), b, 0600)
}

type Watch struct {
	current  string
	failures int
	retry    time.Time
	cursor   int
}

func (w *Watch) due(now time.Time, s State, p Policy) bool {
	last, _ := time.Parse(time.RFC3339, s.UpdatedAt)
	return p.Hours > 0 && s.SubscriptionURL != "" && !now.Before(w.retry) && !now.Before(last.Add(time.Duration(p.Hours)*time.Hour))
}

type measureFunc func(context.Context, string) (bool, error)

func (w *Watch) replacement(ctx context.Context, s State, p Policy, measure measureFunc) string {
	group := p.groupFor(s)
	if group == "" || !s.DesiredEnabled {
		w.current = ""
		w.failures = 0
		return ""
	}
	if w.current != s.SelectedID {
		w.current = s.SelectedID
		w.failures = 0
		w.cursor = 0
	}
	if p.accepts(group, s.SelectedID, s.Nodes) {
		ok, e := measure(ctx, s.SelectedID)
		if e != nil || ok {
			w.failures = 0
			return ""
		}
		w.failures++
		if w.failures < 2 {
			return ""
		}
	}
	// Rotate through candidates even when an entire region is unavailable.
	tested := 0
	for range s.Nodes {
		n := s.Nodes[w.cursor%len(s.Nodes)]
		w.cursor++
		if n.ID == s.SelectedID || p.group(n.Name) != group || matches(n.Name, p.Block) {
			continue
		}
		if ok, e := measure(ctx, n.ID); e == nil && ok {
			return n.ID
		}
		tested++
		if tested >= 3 || ctx.Err() != nil {
			break
		}
	}
	return ""
}

func (m *Manager) Tick(w *Watch) (string, error) {
	if e := m.storageReady(); e != nil {
		return "", e
	}
	p, e := m.Policy()
	if e != nil {
		return "", e
	}
	s, e := m.readState()
	if e != nil {
		return "", e
	}
	due := w.due(m.Now(), s, p)
	if !due && (!s.DesiredEnabled || p.groupFor(s) == "") {
		w.current = ""
		return "idle", nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 150*time.Second)
	defer cancel()
	var id string
	if s.DesiredEnabled && p.groupFor(s) != "" {
		c, ok := m.Core.(*UnixController)
		if !ok {
			return "", fail("control_failed")
		}
		snap, err := c.Snapshot(ctx)
		if err != nil || !snap.Running || snap.Selected != s.SelectedID {
			w.current = ""
			return "", fail("control_failed")
		}
		id = w.replacement(ctx, s, p, c.measure)
	}
	if id == "" && !due {
		return "checked", nil
	}
	// Never hold the manager lock during the periodic probes. Revalidate before writing.
	unlock, e := acquireLock(m.webPath("manager.lock"), false)
	if e != nil {
		return "", e
	}
	defer unlock()
	m.reapJob()
	if j, err := m.readJob(); err == nil && j.Status == "running" {
		return "", fail("busy")
	}
	if e = m.recoverTransaction(); e != nil {
		return "", e
	}
	latest, e := m.readState()
	if e != nil {
		return "", e
	}
	policy, e := m.Policy()
	if e != nil {
		return "", e
	}
	if latest.SelectedID != s.SelectedID || latest.DesiredEnabled != s.DesiredEnabled || latest.UpdatedAt != s.UpdatedAt {
		return "", fail("busy")
	}
	if id != "" {
		group := policy.groupFor(latest)
		if group != p.groupFor(s) || !policy.accepts(group, id, latest.Nodes) {
			return "", fail("busy")
		}
		return "switched", m.perform(ctx, Request{Action: "select", ID: id})
	}
	if w.due(m.Now(), latest, policy) {
		w.retry = m.Now().Add(30 * time.Minute)
		return "updated", m.updateWithPolicy(ctx, "", latest, &policy)
	}
	return "idle", nil
}
