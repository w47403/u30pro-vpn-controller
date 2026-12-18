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
	if e := m.perform(ctx, Request{Action: "profile-refresh", ID: use.ID}); ErrorCode(e) != "profile_stale" || core.refreshes != 0 {
		t.Fatal("stale refresh became a switch", e)
	}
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

func TestEditProfiles(t *testing.T) {
	m, core, original, old := setupUpdate(t)
	ctx := context.Background()
	list := func() []ProfileInfo {
		v, e := m.Profiles()
		if e != nil {
			t.Fatal(e)
		}
		return v
	}
	edit := func(p ProfileInfo, name, url string) error {
		return m.perform(ctx, Request{Action: "profile-edit", ID: p.ID, URL: url, Edit: &ProfileEdit{Name: name, Revision: p.Revision}})
	}
	active := list()[0]
	fetch := m.Fetch
	m.Fetch = func(context.Context, string) ([]byte, error) {
		t.Fatal("rename made a network request")
		return nil, nil
	}
	if e := edit(active, "日本常用", ""); e != nil {
		t.Fatal(e)
	}
	if list()[0].Name != "日本常用" || core.refreshes != 0 {
		t.Fatal("rename changed live provider")
	}
	if e := edit(active, "stale", ""); ErrorCode(e) != "profile_stale" {
		t.Fatal(e)
	}
	if e := m.perform(ctx, Request{Action: "profile-add", ID: "Backup", URL: "https://backup.example.org/path?token=hidden"}); e != nil {
		t.Fatal(e)
	}
	backup := list()[1]
	if e := edit(backup, "日本常用", ""); ErrorCode(e) != "duplicate_profile" {
		t.Fatal(e)
	}
	if e := edit(backup, "Backup", original.SubscriptionURL); ErrorCode(e) != "duplicate_profile" {
		t.Fatal(e)
	}
	m.Fetch = fetch
	if e := m.perform(ctx, Request{Action: "profile-check", ID: backup.ID}); e != nil {
		t.Fatal(e)
	}
	if list()[1].Count != 1 || core.refreshes != 0 {
		t.Fatal("check touched live core")
	}
	if e := edit(backup, "新备用", "https://new.example.org:8443/x?token=hidden"); e != nil {
		t.Fatal(e)
	}
	if p := list()[1]; p.Host != "new.example.org:8443" || p.Name != "新备用" || p.Active {
		t.Fatal(p)
	}
	active = list()[0]
	const target = "https://fresh.example.org/sub?token=hidden"
	if e := edit(active, "替换", target); ErrorCode(e) != "profile_exit" {
		t.Fatal("missing exit", e)
	}
	if list()[0] != active {
		t.Fatal("changed profile on missing exit")
	}
	m.Fetch = func(context.Context, string) ([]byte, error) { return old, nil }
	core.healthErr = true
	if e := edit(active, "替换", target); ErrorCode(e) != "apply_failed" {
		t.Fatal(e)
	}
	if list()[0] != active {
		t.Fatal("lost original name on rollback")
	}
	core.healthErr = false
	if e := edit(active, "替换", target); e != nil {
		t.Fatal(e)
	}
	state, _ := m.readState()
	if state.SubscriptionURL != target || state.SelectedID != original.SelectedID || len(list()) != 2 || !list()[0].Active || list()[0].Name != "替换" {
		t.Fatal("wrong active state")
	}
	b, _ := json.Marshal(list())
	if strings.Contains(string(b), "hidden") || strings.Contains(string(b), "/sub") {
		t.Fatal("private URL exposed")
	}
}

func TestRecoverProfileEdit(t *testing.T) {
	m, _, s, _ := setupUpdate(t)
	pending := profile{Name: "B", URL: "https://backup.example.org/path"}
	entries := []profile{{Name: "A", URL: s.SubscriptionURL, Pending: &pending}}
	b, _ := json.Marshal(entries)
	if e := atomicWrite(m.webPath("profiles.json"), b, 0600); e != nil {
		t.Fatal(e)
	}
	for name, url := range map[string]string{"A": s.SubscriptionURL, "B": pending.URL} {
		s.SubscriptionURL = url
		got, e := m.catalog(s)
		if e != nil || len(got) != 1 || got[0].Name != name || got[0].Pending != nil {
			t.Fatal("incorrect recovery")
		}
	}
}
