package manager

import (
	"context"
	"testing"
	"time"
	"u30pro/webmanager/internal/subscription"
)

func TestWatchFailover(t *testing.T) {
	p := Policy{Failover: true, Groups: []Group{{"日本", []string{"日本", "JP"}}, {"其他", []string{"东京", "US"}}}, Block: []string{"停用"}}
	s := State{DesiredEnabled: true, SelectedID: "a", Nodes: []subscription.Node{
		{ID: "a", Name: "日本 东京"}, {ID: "b", Name: "US"}, {ID: "c", Name: "日本 停用"}, {ID: "d", Name: "jp 02"}}}
	var w Watch
	alive := false
	calls := 0
	check := func(ctx context.Context, id string) (bool, error) {
		calls++
		switch id {
		case "a":
			return alive, nil
		case "d":
			return true, nil
		default:
			t.Fatalf("outside group or blocked: %s", id)
		}
		return false, nil
	}
	for i, expected := range []string{"", "", "", "d"} {
		alive = i == 1
		if id := w.replacement(context.Background(), s, p, check); id != expected {
			t.Fatalf("round %d: %s", i, id)
		}
	}
	if calls != 5 {
		t.Fatal(calls)
	}
	s.Nodes = s.Nodes[:3]
	if w.replacement(context.Background(), s, p, check) != "" {
		t.Fatal("no fallback available")
	}
	s.DesiredEnabled = false
	w.replacement(context.Background(), s, p, check)
	s.DesiredEnabled = true
	s.SelectedID = "Auto"
	w.replacement(context.Background(), s, p, check)
	if calls != 6 {
		t.Fatal("probed while disabled or Auto")
	}
}
func TestWatchRefresh(t *testing.T) {
	m, core, s, _ := setupUpdate(t)
	p := Policy{Hours: 6, Failover: true, Groups: []Group{{"old", []string{"old"}}}}
	if e := m.SavePolicy(p); e != nil {
		t.Fatal(e)
	}
	if e := m.update(context.Background(), "", s); ErrorCode(e) != "profile_exit" || core.refreshes != 0 {
		t.Fatal("lost group", e)
	}
	s.DesiredEnabled = false
	s.UpdatedAt = m.Now().Add(-5 * time.Hour).Format(time.RFC3339)
	if e := m.writeState(s); e != nil {
		t.Fatal(e)
	}
	w := new(Watch)
	if r, e := m.Tick(w); r != "idle" || e != nil {
		t.Fatal(r, e)
	}
	s.UpdatedAt = m.Now().Add(-7 * time.Hour).Format(time.RFC3339)
	if e := m.writeState(s); e != nil {
		t.Fatal(e)
	}
	if _, e := m.Tick(w); ErrorCode(e) != "profile_exit" {
		t.Fatal(e)
	}
	if r, e := m.Tick(w); r != "idle" || e != nil {
		t.Fatal("retry backoff", r, e)
	}
	p.Failover = false
	if e := m.SavePolicy(p); e != nil {
		t.Fatal(e)
	}
	if _, e := m.Tick(new(Watch)); ErrorCode(e) != "profile_exit" {
		t.Fatal("ungrouped manual exit lost", e)
	}
	s.SelectedID = "Auto"
	if e := m.writeState(s); e != nil {
		t.Fatal(e)
	}
	if r, e := m.Tick(new(Watch)); r != "updated" || e != nil || core.refreshes != 0 {
		t.Fatal(r, e)
	}
	if r, e := m.Tick(new(Watch)); r != "idle" || e != nil {
		t.Fatal(r, e)
	}
}
