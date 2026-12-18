package manager

import (
	"context"
	"net"
	"net/http"
	"os"
	"testing"
)

func routeFixture(t *testing.T) (*Manager, RouteEdit) {
	t.Helper()
	m := testManager(t)
	for _, k := range routeBuckets {
		if e := atomicWrite(m.routePath(k), []byte("payload: []\n"), 0600); e != nil {
			t.Fatal(e)
		}
	}
	entries, e := m.Routes()
	if e != nil {
		t.Fatal(e)
	}
	return m, entries[1]
}

func TestRouteSave(t *testing.T) {
	m, r := routeFixture(t)
	ctx := context.Background()
	r.Lines = []string{"Example.Org", "=Api.example.com", "192.0.2.0/24", "192.0.2.1"}
	if e := m.saveRoutes(ctx, r, false); e != nil {
		t.Fatal(e)
	}
	if e := m.saveRoutes(ctx, r, false); ErrorCode(e) != "route_stale" {
		t.Fatal(e)
	}
	entries, e := m.Routes()
	if e != nil {
		t.Fatal(e)
	}
	if got := entries[1].Lines; got[0] != "example.org" || got[1] != "=api.example.com" || got[3] != "192.0.2.1/32" {
		t.Fatal(got)
	}
	direct := entries[2]
	direct.Lines = []string{"example.org"}
	if e := m.saveRoutes(ctx, direct, false); ErrorCode(e) != "route_conflict" {
		t.Fatal(e)
	}
	mode := entries[3]
	mode.Lines = []string{"vpn"}
	if e := m.saveRoutes(ctx, mode, false); e != nil {
		t.Fatal(e)
	}
	if _, e = m.Routes(); e != nil {
		t.Fatal(e)
	}
	for _, bad := range []string{"0.0.0.0/0", "192.0.2.1/24", "https://a.com", "a.com,DIRECT", "-bad.com", "a.com\nMATCH", ""} {
		if _, e := routeRule(bad); e == nil {
			t.Fatal(bad)
		}
	}
	if _, e := (RouteEdit{Bucket: "../../config"}).compile(); e == nil {
		t.Fatal("bad bucket")
	}
}

func TestRouteRollbackOnWrongCount(t *testing.T) {
	m, r := routeFixture(t)
	sock := "/tmp/u30-routes-" + digest([]byte(m.Base))[:12] + ".sock"
	l, e := net.Listen("unix", sock)
	if e != nil {
		t.Fatal(e)
	}
	server := http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if req.Method == "PUT" && req.URL.Path == "/providers/rules/u30-vpn" {
			w.WriteHeader(204)
			return
		}
		if req.Method == "GET" && req.URL.Path == "/providers/rules" {
			w.Write([]byte(`{"providers":{"u30-vpn":{"ruleCount":0}}}`))
			return
		}
		w.WriteHeader(404)
	})}
	go server.Serve(l)
	defer server.Close()
	m.Core = &UnixController{Socket: sock}
	r.Lines = []string{"test.invalid"}
	if e = m.saveRoutes(context.Background(), r, true); ErrorCode(e) != "apply_failed" {
		t.Fatal(e)
	}
	if b, _ := os.ReadFile(m.routePath("vpn")); digest(b) != r.Revision {
		t.Fatal("lost previous rules")
	}
}

func TestBuiltinCounts(t *testing.T) {
	m, _ := routeFixture(t)
	sock := "/tmp/u30-counts-" + digest([]byte(m.Base))[:12] + ".sock"
	m.Core = &UnixController{Socket: sock}
	if counts, order := m.LiveRoutes(); len(counts) != 0 || len(order) != 0 {
		t.Fatal("offline counts")
	}
	l, err := net.Listen("unix", sock)
	if err != nil {
		t.Fatal(err)
	}
	server := http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == "GET" && r.URL.Path == "/rules" {
			w.Write([]byte(`{"rules":[{"type":"DomainSuffix","payload":"gvt1.com","proxy":"VPN"},{"type":"RuleSet","payload":"u30-vpn","proxy":"VPN"},{"type":"Domain","payload":"private","proxy":"private"},{"type":"Match","proxy":"VPN"}]}`))
			return
		}
		if r.Method != "GET" || r.URL.Path != "/providers/rules" {
			w.WriteHeader(404)
			return
		}
		w.Write([]byte(`{"providers":{"cn-domains":{"ruleCount":123456},"cn-addresses":{"ruleCount":0},"u30-vpn":{"ruleCount":9}}}`))
	})}
	go server.Serve(l)
	defer server.Close()
	got, order := m.LiveRoutes()
	if len(order) != 4 || order[0].Key != "gvt1.com" || order[1].Count == nil || *order[1].Count != 9 || order[2].Key != "unknown" || order[2].Action != "unknown" || order[3].Key != "match" {
		t.Fatal(order)
	}
	if n, ok := got["cn-addresses"]; !ok || n != 0 || got["cn-domains"] != 123456 || len(got) != 2 {
		t.Fatal(got)
	}
}
