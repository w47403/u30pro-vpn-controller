package manager

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"unicode"
	"unicode/utf8"

	"gopkg.in/yaml.v3"
)

// Keep annotations separate from provider data and the native app's state.
// Changing a note must never affect the selector, group or stable node ID.
type Mark struct {
	Favorite bool   `json:"favorite"`
	Note     string `json:"note"`
}
type MarkEdit struct {
	Profile string `json:"profile"`
	ID      string `json:"id"`
	Before  *Mark  `json:"before"`
	After   *Mark  `json:"after"`
}

func (r MarkEdit) valid() bool {
	return jobIDPattern.MatchString(r.Profile) && stableID.MatchString(r.ID) && r.Before != nil && r.After != nil &&
		utf8.RuneCountInString(r.After.Note) <= 40 && !strings.ContainsFunc(r.After.Note, unicode.IsControl) && !strings.Contains(r.After.Note, "://")
}

type PanelInfo struct {
	Policy  *Policy         `json:"policy"`
	Watch   string          `json:"watch"`
	Mode    string          `json:"mode"`
	Profile string          `json:"profile"`
	Marks   map[string]Mark `json:"marks"`
}

func activeProfile(s State) string {
	if s.SubscriptionURL == "" {
		return ""
	}
	return (profile{URL: s.SubscriptionURL}).id()
}

func (m *Manager) marks(s State) (map[string]Mark, error) {
	out := map[string]Mark{}
	if s.SubscriptionURL == "" {
		return out, nil
	}
	data, err := readBounded(m.webPath("marks-"+activeProfile(s)+".json"), 2<<20)
	if os.IsNotExist(err) {
		return out, nil
	}
	if err != nil || strictJSON(data, &out) != nil || out == nil {
		return nil, fail("storage_failed")
	}
	return out, nil
}
func (m *Manager) saveMark(s State, r MarkEdit) error {
	if !r.valid() {
		return fail("invalid_request")
	}
	if activeProfile(s) != r.Profile {
		return fail("profile_stale")
	}
	found := false
	for _, n := range s.Nodes {
		if n.ID == r.ID {
			found = true
			break
		}
	}
	if !found {
		return fail("invalid_node")
	}
	marks, err := m.marks(s)
	if err != nil {
		return err
	}
	if marks[r.ID] != *r.Before {
		return fail("mark_stale")
	}
	next := *r.After
	next.Note = strings.TrimSpace(next.Note)
	if next == (Mark{}) {
		delete(marks, r.ID)
	} else {
		marks[r.ID] = next
	}
	b, err := json.Marshal(marks)
	if err != nil || len(b) > 2<<20 {
		return fail("storage_failed")
	}
	return atomicWrite(m.webPath("marks-"+r.Profile+".json"), b, 0600)
}

// One PID write on daemon start. Reading a status page neither takes the
// watchdog's lock nor treats the short-lived CLI itself as a running daemon.
func (m *Manager) watchState() string {
	b, err := readBounded(m.webPath("watch.lock"), 64)
	if os.IsNotExist(err) {
		return "offline"
	}
	pid, e := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil || e != nil || pid <= 0 {
		return "unknown"
	}
	dir := "/proc/" + strconv.Itoa(pid)
	exe, e := os.Readlink(dir + "/exe")
	if os.IsNotExist(e) {
		return "offline"
	}
	if e != nil {
		return "unknown"
	}
	if exe != filepath.Join(m.Base, "vpnwatch") {
		return "offline"
	}
	args, e := os.ReadFile(dir + "/cmdline")
	if e != nil {
		return "unknown"
	}
	parts := strings.Split(string(args), "\x00")
	if len(parts) < 2 || parts[1] != "run" {
		return "offline"
	}
	return "running"
}
func (m *Manager) panelInfo(s State) *PanelInfo {
	info := &PanelInfo{Profile: activeProfile(s), Watch: m.watchState(), Mode: "unknown"}
	if p, err := m.Policy(); err == nil {
		info.Policy = &p
	}
	if marks, err := m.marks(s); err == nil {
		info.Marks = map[string]Mark{}
		for _, n := range s.Nodes {
			if v, ok := marks[n.ID]; ok {
				info.Marks[n.ID] = v
			}
		}
	}
	// Home shows only the saved mode. Query live provider counts on the routes tab.
	var f ruleFile
	if raw, err := readBounded(m.routePath("all"), 32768); err == nil && yaml.Unmarshal(raw, &f) == nil && f.Payload != nil {
		if len(f.Payload) == 0 {
			info.Mode = "cn"
		} else if slices.Equal(f.Payload, allTraffic) {
			info.Mode = "vpn"
		}
	}
	return info
}

const maxFiltered = 80

func validFiltered(r Request) bool {
	if r.Action != "probe-filtered" || !jobIDPattern.MatchString(r.Profile) || len(r.IDs) < 1 || len(r.IDs) > maxFiltered {
		return false
	}
	seen := map[string]bool{}
	for _, id := range r.IDs {
		if seen[id] || !stableID.MatchString(id) {
			return false
		}
		seen[id] = true
	}
	return true
}
func filteredShape(b []byte, r Request) bool {
	return r.V == 1 && validFiltered(r) && exactProbeFields(b, "v", "issuedAt", "nonce", "action", "profile", "ids")
}

// Validate the whole set before measuring any member. Only the existing
// provider-scoped single probe is used, even if all rows happen to match.
func (m *Manager) probeFiltered(ctx context.Context, s State, r Request) error {
	if !validFiltered(r) {
		return fail("invalid_request")
	}
	if r.Profile != activeProfile(s) {
		return fail("profile_stale")
	}
	if !s.DesiredEnabled || m.Core == nil {
		return fail("vpn_stopped")
	}
	ctx, cancel := context.WithTimeout(ctx, manualProbeTotalTimeout)
	defer cancel()
	snap, err := m.Core.Snapshot(ctx)
	if err != nil || !snap.Running {
		return fail("vpn_stopped")
	}
	saved := make(map[string]bool, len(s.Nodes))
	for _, n := range s.Nodes {
		saved[n.ID] = true
	}
	for _, id := range r.IDs {
		if _, ok := snap.Nodes[id]; !ok || !saved[id] {
			return fail("invalid_node")
		}
	}
	var workers sync.WaitGroup
	work := make(chan string, len(r.IDs))
	for _, id := range r.IDs {
		work <- id
	}
	close(work)
	for range min(manualProbeConcurrency, len(r.IDs)) {
		workers.Go(func() {
			for id := range work {
				if ctx.Err() != nil {
					return
				}
				if m.Core.ProbeNode(ctx, id) != nil {
					cancel()
					return
				}
			}
		})
	}
	workers.Wait()
	if ctx.Err() != nil {
		return fail("probe_failed")
	}
	return nil
}
