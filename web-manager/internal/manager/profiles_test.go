package manager

import (
	"context"
	"encoding/json"
	"os"
	"strings"
	"testing"
	"time"
)

func TestProfileSwitchRollbackAndHistory(t *testing.T) {
	m, core, s, old := setupUpdate(t)
	ctx := context.Background()
	const target = "https://example.org/sub?token=NEVER_LOG"
	add := Request{Action: "profile-add", ID: "备用", URL: target}
	if err := m.perform(ctx, add); err != nil {
		t.Fatal(err)
	}
	if err := m.perform(ctx, add); ErrorCode(err) != "duplicate_profile" {
		t.Fatal(err)
	}
	list, err := m.Profiles()
	if err != nil || len(list) != 2 || !list[0].Active || list[1].Active {
		t.Fatal(list, err)
	}
	if info, e := os.Stat(m.webPath("profiles.json")); e != nil || info.Mode().Perm() != 0600 {
		t.Fatal("profile permissions")
	}
	remove := Request{Action: "profile-remove", ID: list[0].ID}
	if m.perform(ctx, remove) == nil {
		t.Fatal("removed active subscription")
	}
	use := Request{Action: "profile-use", ID: list[1].ID}
	core.healthErr = true
	if e := m.perform(ctx, use); ErrorCode(e) != "apply_failed" {
		t.Fatal(e)
	}
	current, _ := m.readState()
	if current.SubscriptionURL != s.SubscriptionURL || core.selected != s.SelectedID {
		t.Fatal("failed switch changed active profile")
	}
	core.healthErr = false
	if e := m.perform(ctx, use); e != nil {
		t.Fatal(e)
	}
	current, _ = m.readState()
	if current.SubscriptionURL != target {
		t.Fatal("switch not persisted")
	}
	m.Fetch = func(context.Context, string) ([]byte, error) { return old, nil }
	use.ID = list[0].ID
	if e := m.perform(ctx, use); e != nil {
		t.Fatal(e)
	}
	current, _ = m.readState()
	if current.SelectedID != s.SelectedID || core.selected != s.SelectedID {
		t.Fatal("lost selected node")
	}
	remove.ID = list[1].ID
	if e := m.perform(ctx, remove); e != nil {
		t.Fatal(e)
	}
	events, err := m.Events()
	if err != nil || len(events) != 3 || events[2].Code != "apply_failed" || events[0].Code != "" {
		t.Fatal(err, events)
	}
	b, _ := json.Marshal([]any{events, list})
	if strings.Contains(string(b), "SECRET") || strings.Contains(string(b), "NEVER_LOG") {
		t.Fatal("subscription leak")
	}
}
func TestEventBoundsAndInterval(t *testing.T) {
	m := testManager(t)
	for i := 0; i < 43; i++ {
		m.record("switch", "Japan", "Tokyo", nil)
	}
	events, err := m.Events()
	if err != nil || len(events) != 40 {
		t.Fatal(err, len(events))
	}
	w := Watch{interval: 3}
	if w.Delay() != 3*time.Minute {
		t.Fatal(w.Delay())
	}
	w.failures = 1
	if w.Delay() != time.Minute {
		t.Fatal(w.Delay())
	}
}
