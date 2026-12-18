package manager

import (
	"context"
	"net/netip"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"gopkg.in/yaml.v3"
)

// The pinned gateway chooses the action and precedence. Only these file-backed
// classical rule sets can change. The client never supplies a path or raw YAML.
var routeBuckets = []string{"reject", "vpn", "direct", "all"}
var labelPattern = regexp.MustCompile("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$")
var allTraffic = []string{"DOMAIN-REGEX,^.+$", "IP-CIDR,0.0.0.0/0,no-resolve"}

type RouteEdit struct {
	Bucket   string   `json:"bucket"`
	Revision string   `json:"revision"`
	Lines    []string `json:"lines"`
}
type ruleFile struct {
	Payload []string `yaml:"payload"`
}

func routeRule(raw string) (string, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	if strings.Contains(v, "/") {
		prefix, e := netip.ParsePrefix(v)
		if e != nil || !prefix.Addr().Is4() || prefix.Bits() == 0 || prefix != prefix.Masked() {
			return "", fail("route_invalid")
		}
		return "IP-CIDR," + prefix.String() + ",no-resolve", nil
	}
	if ip, e := netip.ParseAddr(v); e == nil && ip.Is4() {
		return "IP-CIDR," + ip.String() + "/32,no-resolve", nil
	}
	kind := "DOMAIN-SUFFIX,"
	if strings.HasPrefix(v, "=") {
		v = v[1:]
		kind = "DOMAIN,"
	}
	v = strings.TrimSuffix(v, ".")
	labels := strings.Split(v, ".")
	if len(v) > 253 || len(labels) < 2 || !strings.ContainsAny(labels[len(labels)-1], "abcdefghijklmnopqrstuvwxyz") {
		return "", fail("route_invalid")
	}
	for _, label := range labels {
		if !labelPattern.MatchString(label) {
			return "", fail("route_invalid")
		}
	}
	return kind + v, nil
}

func (r RouteEdit) compile() ([]string, error) {
	valid := false
	for _, k := range routeBuckets {
		if k == r.Bucket {
			valid = true
		}
	}
	if !valid || len(r.Lines) > 128 {
		return nil, fail("route_invalid")
	}
	if r.Bucket == "all" {
		if len(r.Lines) == 0 {
			return []string{}, nil
		}
		if len(r.Lines) == 1 && r.Lines[0] == "vpn" {
			return allTraffic, nil
		}
		return nil, fail("route_invalid")
	}
	rules := []string{}
	seen := map[string]bool{}
	for _, line := range r.Lines {
		rule, e := routeRule(line)
		if e != nil || seen[rule] {
			return nil, fail("route_invalid")
		}
		seen[rule] = true
		rules = append(rules, rule)
	}
	return rules, nil
}
func (m *Manager) routePath(k string) string { return filepath.Join(m.Base, "cache", "u30-"+k+".yaml") }

func (m *Manager) Routes() ([]RouteEdit, error) {
	out := []RouteEdit{}
	for _, k := range routeBuckets {
		b, e := readBounded(m.routePath(k), 32768)
		var f ruleFile
		if e != nil || yaml.Unmarshal(b, &f) != nil || f.Payload == nil {
			return nil, fail("route_unavailable")
		}
		r := RouteEdit{Bucket: k, Revision: digest(b), Lines: []string{}}
		if k == "all" && len(f.Payload) > 0 {
			r.Lines = []string{"vpn"}
		} else {
			for _, rule := range f.Payload {
				p := strings.Split(rule, ",")
				if len(p) < 2 {
					return nil, fail("route_invalid")
				}
				v := p[1]
				if p[0] == "DOMAIN" {
					v = "=" + v
				}
				r.Lines = append(r.Lines, v)
			}
		}
		expected, e := r.compile()
		if e != nil || strings.Join(expected, "\n") != strings.Join(f.Payload, "\n") {
			return nil, fail("route_invalid")
		}
		out = append(out, r)
	}
	return out, nil
}

func (c *UnixController) reloadRules(ctx context.Context, k string, count int) error {
	name := "u30-" + k
	if e := c.call(ctx, "PUT", "/providers/rules/"+name, nil, nil); e != nil {
		return e
	}
	counts, err := c.ruleCounts(ctx)
	if err != nil {
		return err
	}
	if n, ok := counts[name]; !ok || n != count {
		return fail("apply_failed")
	}
	return nil
}

func (c *UnixController) ruleCounts(ctx context.Context) (map[string]int, error) {
	var response struct {
		Providers map[string]struct {
			Count *int `json:"ruleCount"`
		} `json:"providers"`
	}
	if err := c.call(ctx, "GET", "/providers/rules", nil, &response); err != nil {
		return nil, err
	}
	counts := make(map[string]int)
	for name, p := range response.Providers {
		if p.Count != nil && *p.Count >= 0 {
			counts[name] = *p.Count
		}
	}
	return counts, nil
}

// Only export known gateway rules, never arbitrary provider names or payloads.
// Preserve unknown rows as placeholders so their priority remains visible.
type RuleRow struct {
	Key    string `json:"key"`
	Action string `json:"action"`
	Count  *int   `json:"count,omitempty"`
}
type coreRule struct {
	Type    string `json:"type"`
	Payload string `json:"payload"`
	Proxy   string `json:"proxy"`
}

func (r coreRule) row(counts map[string]int) RuleRow {
	row := RuleRow{Key: "unknown", Action: "unknown"}
	switch r.Proxy {
	case "REJECT", "DIRECT", "VPN":
		row.Action = r.Proxy
	}
	switch r.Type {
	case "DomainRegex":
		if r.Payload == `^r+[0-9]+(---|\.)sn-(2x3|ni5|j5o)[a-zA-Z0-9]+\.(xn--ngstr-lra8j|gvt1)\.com$` {
			row.Key = "ggc"
		}
	case "DomainSuffix":
		switch r.Payload {
		case "cn", "xn--ngstr-lra8j.com", "gvt1.com", "gvt2.com", "gvt3.com":
			row.Key = r.Payload
		}
	case "Domain":
		switch r.Payload {
		case "dl.google.com", "dl-ssl.google.com", "redirector.c.play.google.com":
			row.Key = r.Payload
		}
	case "RuleSet":
		switch r.Payload {
		case "cn-domains", "cn-addresses", "u30-reject", "u30-vpn", "u30-direct", "u30-all":
			row.Key = r.Payload
			if n, ok := counts[r.Payload]; ok {
				row.Count = &n
			}
		}
	case "Match":
		row.Key = "match"
	}
	return row
}

// Both queries are optional: editing saved rules must work with the VPN off.
func (m *Manager) LiveRoutes() (map[string]int, []RuleRow) {
	result := make(map[string]int)
	c, ok := m.Core.(*UnixController)
	if !ok {
		return result, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	counts, _ := c.ruleCounts(ctx)
	for _, key := range []string{"cn-domains", "cn-addresses"} {
		if n, ok := counts[key]; ok {
			result[key] = n
		}
	}
	var live struct {
		Rules []coreRule `json:"rules"`
	}
	if _, err := c.callStatus(ctx, "GET", "/rules", nil, &live, 128<<10); err != nil || len(live.Rules) > 256 {
		return result, nil
	}
	var rows []RuleRow
	for _, r := range live.Rules {
		rows = append(rows, r.row(counts))
	}
	return result, rows
}

// Replace one file atomically under manager.lock. A failed hot reload restores
// both the old file and provider. No core restart or selector update is needed.
func (m *Manager) saveRoutes(ctx context.Context, r RouteEdit, running bool) error {
	rules, e := r.compile()
	if e != nil {
		return e
	}
	entries, e := m.Routes()
	if e != nil {
		return e
	}
	oldCount := 0
	used := map[string]bool{}
	for _, entry := range entries {
		existing, _ := entry.compile()
		if entry.Bucket == r.Bucket {
			if r.Revision != entry.Revision {
				return fail("route_stale")
			}
			oldCount = len(existing)
		} else {
			for _, rule := range existing {
				used[rule] = true
			}
		}
	}
	for _, rule := range rules {
		if used[rule] {
			return fail("route_conflict")
		}
	}
	path := m.routePath(r.Bucket)
	old, e := readBounded(path, 32768)
	if e != nil || digest(old) != r.Revision {
		return fail("route_stale")
	}
	b, e := yaml.Marshal(ruleFile{rules})
	if e != nil || len(b) > 32768 {
		return fail("route_invalid")
	}
	c, ok := m.Core.(*UnixController)
	if running && !ok {
		return fail("control_failed")
	}
	if e = atomicWrite(path, b, 0600); e != nil {
		return e
	}
	if !running || c.reloadRules(ctx, r.Bucket, len(rules)) == nil {
		return nil
	}
	undo, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if atomicWrite(path, old, 0600) != nil || c.reloadRules(undo, r.Bucket, oldCount) != nil {
		return fail("rollback_failed")
	}
	return fail("apply_failed")
}

func (m *Manager) ApplyRoutes(encoded string) error { return m.applyEdit(encoded, "routes-save") }
func (m *Manager) ApplyMark(encoded string) error   { return m.applyEdit(encoded, "mark-save") }
func (m *Manager) applyEdit(encoded, action string) error {
	if e := m.storageReady(); e != nil {
		return e
	}
	unlock, e := acquireLock(m.webPath("manager.lock"), false)
	if e != nil {
		return e
	}
	defer unlock()
	key, e := m.privateKey()
	if e != nil {
		return e
	}
	req, e := Decrypt(encoded, key, m.Now())
	if e != nil || req.Action != action {
		return fail("invalid_request")
	}
	if e = m.rememberNonce(req.Nonce); e != nil {
		return e
	}
	m.reapJob()
	if j, err := m.readJob(); err == nil && j.Status == "running" {
		return fail("busy")
	}
	s, e := m.readState()
	if e != nil {
		return e
	}
	if action == "mark-save" {
		return m.saveMark(s, *req.Mark)
	}
	state, e := readBounded(filepath.Join(m.Base, "state"), 128)
	if e != nil {
		return fail("control_failed")
	}
	running := strings.TrimSpace(string(state)) == "RUNNING"
	if running != s.DesiredEnabled || (!running && strings.TrimSpace(string(state)) != "STOPPED") {
		return fail("control_failed")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 7*time.Second)
	defer cancel()
	return m.saveRoutes(ctx, *req.Routes, running)
}
