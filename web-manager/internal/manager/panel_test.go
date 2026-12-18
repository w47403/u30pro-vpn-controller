package manager

import (
	"bytes"
	"context"
	"encoding/json"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"u30pro/webmanager/internal/subscription"
)

func TestKeepManualExitWhenMissing(t *testing.T) {
	for _, path := range []string{"timer", "web", "native", "disabled"} {
		t.Run(path, func(t *testing.T) {
			m, core, s, old := setupUpdate(t)
			s.UpdatedAt = m.Now().Add(-7 * time.Hour).Format(time.RFC3339)
			s.DesiredEnabled = path != "disabled"
			if e := m.writeState(s); e != nil {
				t.Fatal(e)
			}
			if e := m.SavePolicy(Policy{Hours: 6, Minutes: 3, Failover: true, Groups: []Group{{"Japan", []string{"JP"}}}}); e != nil {
				t.Fatal(e)
			}
			var e error
			switch path {
			case "timer":
				_, e = m.Tick(&Watch{})
			case "web":
				e = m.perform(t.Context(), Request{Action: "profile-refresh", ID: activeProfile(s)})
			default:
				e = m.perform(t.Context(), Request{Action: "update-subscription"})
			}
			if ErrorCode(e) != "profile_exit" {
				t.Fatal(e)
			}
			after, err := m.readState()
			data, _ := os.ReadFile(m.providerPath())
			if err != nil || after.SelectedID != s.SelectedID || after.UpdatedAt != s.UpdatedAt || !bytes.Equal(data, old) || core.refreshes != 0 || core.selects != 0 {
				t.Fatal("manual selection or provider changed")
			}
			events, err := m.Events()
			if err != nil || len(events) != 1 || events[0].Code != "profile_exit" || events[0].Changes == nil || events[0].Changes.Removed != 1 || events[0].Changes.Added != 1 {
				t.Fatal(events, err)
			}
		})
	}
}
func TestIdenticalSubscriptionOnlyAdvancesTimestamp(t *testing.T) {
	m, core, s, _ := setupUpdate(t)
	m.Fetch = func(context.Context, string) ([]byte, error) {
		return []byte(`proxies: [{name: old, type: vless, server: old.example.com, port: 443, uuid: 00000000-0000-0000-0000-000000000001}]`), nil
	}
	if err := m.SavePolicy(Policy{Hours: 6}); err != nil {
		t.Fatal(err)
	}
	before, _ := os.Stat(m.providerPath())
	if r, err := m.Tick(new(Watch)); err != nil || r != "updated" {
		t.Fatal(r, err)
	}
	now, _ := os.Stat(m.providerPath())
	after, _ := m.readState()
	events, _ := m.Events()
	if !os.SameFile(now, before) || core.refreshes != 0 || core.selects != 0 || after.SelectedID != s.SelectedID || after.UpdatedAt == s.UpdatedAt || len(events) != 1 || !events[0].Changes.Unchanged {
		t.Fatal("redundant apply or incorrect event", events)
	}
	if r, err := m.Tick(new(Watch)); err != nil || r != "idle" {
		t.Fatal(r, err)
	}
	core.selected = "Auto"
	if err := m.update(t.Context(), "", after); err != nil || core.refreshes != 1 || core.selected != s.SelectedID {
		t.Fatal("live selector drift incorrectly skipped", err)
	}
}
func TestDifferencesByIdentity(t *testing.T) {
	c := nodeChanges([]subscription.Node{{ID: "1", Name: "A"}, {ID: "2", Name: "B"}}, []subscription.Node{{ID: "1", Name: "C"}, {ID: "3", Name: "B"}})
	if c != (Changes{Before: 2, After: 2, Added: 1, Removed: 1, Renamed: 1}) {
		t.Fatal(c)
	}
}
func TestMarksEncryptedScopedAndStale(t *testing.T) {
	m, core, s, _ := setupUpdate(t)
	if err := m.createKey(); err != nil {
		t.Fatal(err)
	}
	key, _ := m.privateKey()
	mark := MarkEdit{ID: s.SelectedID, Profile: activeProfile(s), Before: &Mark{}, After: &Mark{Favorite: true, Note: "常用节点"}}
	r := Request{V: 1, Nonce: "AAAAAAAAAAAAAAAAAAAAAA", IssuedAt: m.Now().UnixMilli(), Action: "mark-save", Mark: &mark}
	encoded := seal(t, key, r)
	if err := m.ApplyMark(encoded); err != nil {
		t.Fatal(err)
	}
	if ErrorCode(m.ApplyMark(encoded)) != "replayed_request" {
		t.Fatal("replay")
	}
	info, err := m.PanelStatus()
	if err != nil || info.Panel.Marks[s.SelectedID] != *mark.After || info.Panel.Watch != "offline" || core.selects != 0 || core.refreshes != 0 {
		t.Fatal("mark save", err)
	}
	if ErrorCode(m.saveMark(s, mark)) != "mark_stale" {
		t.Fatal("stale write")
	}
	other := s
	other.SubscriptionURL = "https://other.example/"
	if len(m.panelInfo(other).Marks) != 0 || ErrorCode(m.saveMark(other, mark)) != "profile_stale" {
		t.Fatal("profile leak")
	}
	mark.Before = mark.After
	mark.After = &Mark{Note: "https://not-a-note.example"}
	if ErrorCode(m.saveMark(s, mark)) != "invalid_request" {
		t.Fatal("URL accepted")
	}
	mark.After = &Mark{}
	if err = m.saveMark(s, mark); err != nil || len(m.panelInfo(s).Marks) != 0 {
		t.Fatal("remove annotation", err)
	}
}

type subsetCore struct {
	*fakeCore
	nodes map[string]NativeNode
	mu    sync.Mutex
	ids   map[string]int
}

func (c *subsetCore) Snapshot(context.Context) (NativeSnapshot, error) {
	return NativeSnapshot{Nodes: c.nodes, Running: true}, nil
}
func (c *subsetCore) Probe(context.Context) error { panic("full probe") }
func (c *subsetCore) ProbeNode(_ context.Context, id string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.ids[id]++
	return nil
}
func TestFilteredWorker(t *testing.T) {
	m, core, s, _ := setupUpdate(t)
	c := &subsetCore{fakeCore: core, nodes: map[string]NativeNode{s.SelectedID: {}}, ids: map[string]int{}}
	m.Core = c
	ids := []string{"n-1111111111111111", "n-2222222222222222"}
	for _, id := range ids {
		s.Nodes = append(s.Nodes, subscription.Node{ID: id})
		c.nodes[id] = NativeNode{}
	}
	if err := m.writeState(s); err != nil {
		t.Fatal(err)
	}
	r := Request{V: 1, Action: "probe-filtered", Nonce: "AAAAAAAAAAAAAAAAAAAAAA", IssuedAt: m.Now().UnixMilli(), Profile: activeProfile(s), IDs: ids}
	if err := m.createKey(); err != nil {
		t.Fatal(err)
	}
	key, _ := m.privateKey()
	if _, err := Decrypt(seal(t, key, r), key, m.Now()); err != nil {
		t.Fatal(err)
	}
	for _, bad := range [][]string{nil, {ids[0], ids[0]}, {"Auto"}, make([]string, maxFiltered+1)} {
		v := r
		v.IDs = bad
		if _, e := Decrypt(seal(t, key, v), key, m.Now()); e == nil {
			t.Fatal("bad ids")
		}
	}
	v := r
	v.URL = "https://other.example/"
	if _, e := Decrypt(seal(t, key, v), key, m.Now()); e == nil {
		t.Fatal("caller URL")
	}
	v = r
	v.Profile = strings.Repeat("1", 32)
	if ErrorCode(m.perform(t.Context(), v)) != "profile_stale" {
		t.Fatal("stale profile")
	}
	delete(c.nodes, ids[1])
	if ErrorCode(m.perform(t.Context(), r)) != "invalid_node" || len(c.ids) > 0 {
		t.Fatal("partial probe")
	}
	c.nodes[ids[1]] = NativeNode{}
	raw, _ := json.Marshal(r)
	job := jobDisk{Job: Job{ID: strings.Repeat("a", 32), Kind: r.Action, Status: "running"}}
	if e := m.writeJob(job); e != nil {
		t.Fatal(e)
	}
	if e := atomicWrite(m.webPath("job-request.json"), raw, 0600); e != nil {
		t.Fatal(e)
	}
	if e := m.Worker(job.ID); e != nil {
		t.Fatal(e)
	}
	if len(c.ids) != 2 || c.ids[ids[0]] != 1 || c.ids[ids[1]] != 1 || core.selects != 0 || core.refreshes != 0 {
		t.Fatal("unexpected probes", c.ids)
	}
}
