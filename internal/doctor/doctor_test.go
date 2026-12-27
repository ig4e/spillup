package doctor

import (
	"strings"
	"testing"
	"time"

	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/logins"
	"github.com/darkyeg/spinup/internal/tailnet"
)

func levels(s Section) []Level {
	var out []Level
	for _, c := range s.Checks {
		out = append(out, c.Level)
	}
	return out
}

func has(s Section, level Level, text string) bool {
	for _, c := range s.Checks {
		if c.Level == level && strings.Contains(c.Label, text) {
			return true
		}
	}
	return false
}

func TestAccounts(t *testing.T) {
	leading := api.Report{Leading: true, ProxyRunning: true, Accounts: []logins.Summary{{Type: "claude"}, {Type: "codex"}}}
	cases := []struct {
		name  string
		svc   Service
		level Level
		text  string
	}{
		{"not set up", Service{}, Fail, "isn't set up"},
		{"not answering", Service{Installed: true, Problem: "refused"}, Fail, "doesn't answer: refused"},
		{"held here with logins", Service{Installed: true, Report: &leading}, OK, "1 claude, 1 codex"},
		{"held here without logins", Service{Installed: true, Report: &api.Report{Leading: true, ProxyRunning: true}}, Warn, "no logins yet"},
		{"held here but the proxy is down", Service{Installed: true, Report: &api.Report{Leading: true}}, Fail, "isn't running"},
		{"waiting", Service{Installed: true, Report: &api.Report{Waiting: "hub online but silent"}}, Warn, "hub online but silent"},
		{"held elsewhere", Service{Installed: true, Report: &api.Report{Leader: "office-pc"}}, OK, "held by office-pc"},
		{"proxy behind", Service{Installed: true, Report: &leading, ProxyVersion: "1.0", ProxyLatest: "1.1"}, Warn, "latest is 1.1"},
		{"macOS holder", Service{Installed: true, Report: &leading, LoginOnly: true}, Warn, "only while you are logged in"},
		{"proxy version unknown", Service{Installed: true, Report: &leading, ProxyLatest: "1.1"}, OK, "held here"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if s := Accounts(c.svc, 8317); !has(s, c.level, c.text) {
				t.Errorf("no %v check mentioning %q in %+v", c.level, c.text, s.Checks)
			}
		})
	}
	if s := Accounts(Service{Installed: true, Report: &leading, ProxyLatest: "1.1"}, 8317); has(s, Warn, "latest") {
		t.Error("an unknown proxy version must not warn about updates")
	}
}

func TestNetwork(t *testing.T) {
	now := time.Now()
	st := tailnet.Status{Running: true, BackendState: "Running", MagicDNS: true, CertDomains: []string{"x"},
		Self: tailnet.Node{Name: "pc", IsSelf: true},
		Peers: []tailnet.Node{
			{Name: "laptop", Online: true},
			{Name: "phone"},
			{Name: "mac", Online: true, KeyExpiry: now.Add(48 * time.Hour)},
			{Name: "old", Expired: true},
		}}
	s := Network(st, map[string]tailnet.Path{"laptop": {Kind: tailnet.Relay, Via: "DERP(fra)"}}, now)
	for _, want := range []struct {
		level Level
		text  string
	}{
		{OK, "running as pc"}, {Warn, "laptop: relay"}, {OK, "phone: offline"},
		{Warn, "mac: Tailscale login expires in 2 days"}, {Fail, "old: Tailscale login expired"},
	} {
		if !has(s, want.level, want.text) {
			t.Errorf("no %v check mentioning %q in %+v", want.level, want.text, s.Checks)
		}
	}
	if s := Network(tailnet.Status{}, nil, now); !has(s, Fail, "not installed") {
		t.Errorf("no Tailscale must fail: %+v", s.Checks)
	}
	if s := Network(tailnet.Status{Running: true, MagicDNS: false}, nil, now); !has(s, Warn, "HTTPS") || !has(s, Warn, "MagicDNS") {
		t.Errorf("off certificates and MagicDNS must warn: %+v", s.Checks)
	}
}

func TestAgentsToolsUpdate(t *testing.T) {
	if got := levels(Agents(nil, nil, nil, 3)); len(got) != 2 || got[0] != OK || got[1] != OK {
		t.Errorf("all matching: %v", got)
	}
	if s := Agents([]string{"tdd"}, []string{"extra"}, []string{"settings.json"}, 3); Failures([]Section{s}) != 2 {
		t.Errorf("missing, unlisted and drifted must fail: %+v", s.Checks)
	}
	if Failures([]Section{Tools([]string{"rg"}, 12)}) != 1 || Failures([]Section{Tools(nil, 12)}) != 0 {
		t.Error("missing tools fail, none missing passes")
	}
	for _, c := range []struct {
		running, latest string
		level           Level
	}{
		{"v1.0.0", "1.0.0", OK}, {"v1.0.0", "1.1.0", Warn}, {"dev", "1.1.0", OK}, {"v1.0.0", "", OK},
	} {
		if got := Update(c.running, c.latest).Checks[0].Level; got != c.level {
			t.Errorf("Update(%q, %q) = %v, want %v", c.running, c.latest, got, c.level)
		}
	}
}

func TestIntegrationChecks(t *testing.T) {
	if Failures([]Section{T3(T3Facts{App: true})}) != 1 {
		t.Error("T3's app without its command line must fail")
	}
	good := T3(T3Facts{Installed: true, StartsAsChosen: true, Startup: "service", LinkingOn: true, NetworkAccess: true, Linked: 2})
	if Failures([]Section{good}) != 0 || !strings.Contains(good.Checks[3].Label, "2 machines") {
		t.Errorf("a linked T3: %+v", good)
	}
	if Failures([]Section{Proxy(ProxyFacts{ForeignOnPort: true, Port: 8317})}) != 1 {
		t.Error("another program on spillup's port must fail")
	}
	if Failures([]Section{Proxy(ProxyFacts{Leading: true, Running: true, KeyProblem: "403"})}) != 1 {
		t.Error("a refused key must fail")
	}
	if Failures([]Section{Proxy(ProxyFacts{OwnProviders: []string{"claude"}})}) != 1 {
		t.Error("own sign-ins that don't run must fail")
	}
	if got := Proxy(ProxyFacts{}); len(got.Checks) != 1 || got.Checks[0].Level != OK {
		t.Errorf("a worker: %+v", got)
	}
}

func TestEveryProblemHasAButtonThatSettlesItOrLeadsThere(t *testing.T) {
	now := time.Now()
	sections := []Section{
		Tools([]string{"gh"}, 3), Network(tailnet.Status{}, nil, now),
		Network(tailnet.Status{Running: true, Self: tailnet.Node{Name: "desk", IP: "100.64.0.1", Expired: true},
			Peers: []tailnet.Node{{Name: "node", IP: "100.64.0.2", KeyExpiry: now.Add(48 * time.Hour)}}}, nil, now),
		Accounts(Service{}, 8317), Accounts(Service{Installed: true, Problem: "refused"}, 8317),
		Accounts(Service{Installed: true, Report: &api.Report{Leading: true}}, 8317),
		Accounts(Service{Installed: true, Report: &api.Report{Waiting: "x"}}, 8317),
		Accounts(Service{Installed: true, Report: &api.Report{}, LoginOnly: true, ProxyVersion: "1", ProxyLatest: "2"}, 8317),
		Agents([]string{"a"}, []string{"b"}, []string{"c"}, 1), Update("v0.1.0", "v0.2.0"),
		T3(T3Facts{}), T3(T3Facts{Installed: true, Startup: "app", StaleQuotaKeys: 1, Ending: []string{"phone (2 days)"}}),
		T3(T3Facts{Installed: true, NetworkAccess: true, AwaitsRestart: true, Problem: "x"}),
		Proxy(ProxyFacts{ForeignOnPort: true, Leading: true, OwnProviders: []string{"claude"}}),
		Proxy(ProxyFacts{Leading: true, Running: true, KeyProblem: "401"}),
	}
	for _, s := range sections {
		for _, c := range s.Checks {
			if c.Level != OK && (c.Action == nil || c.Action.Label == "") {
				t.Errorf("%s: %q leaves the user with %q", s.Title, c.Label, c.Fix)
			}
		}
	}
}

func TestALoginThatLastsForMonthsIsNotAWarning(t *testing.T) {
	now := time.Now()
	st := tailnet.Status{Running: true, MagicDNS: true, CertDomains: []string{"x"}, Self: tailnet.Node{Name: "desk"},
		Peers: []tailnet.Node{{Name: "node", IP: "100.64.0.2", KeyExpiry: now.Add(164 * 24 * time.Hour)}}}
	for _, c := range Network(st, nil, now).Checks {
		if c.Level != OK {
			t.Errorf("%q is a warning", c.Label)
		}
	}
}
