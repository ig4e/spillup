// Package doctor turns facts about this machine into checks, each with the command that fixes it.
package doctor

import (
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/release"
	"github.com/darkyeg/spinup/internal/tailnet"
)

type Level int

const (
	OK Level = iota
	Warn
	Fail
)

type Check struct {
	ID    string
	Level Level
	Label string
	// Fix is what to type or do; Action is the button that does it.
	Fix    string
	Action *Action
}

type Section struct {
	Title  string
	Checks []Check
}

// Failures counts the checks that need fixing.
func Failures(sections []Section) int {
	n := 0
	for _, s := range sections {
		for _, c := range s.Checks {
			if c.Level == Fail {
				n++
			}
		}
	}
	return n
}

func ok(id, label string) Check        { return Check{ID: id, Level: OK, Label: label} }
func warn(id, label, fix string) Check { return Check{ID: id, Level: Warn, Label: label, Fix: fix} }
func fail(id, label, fix string) Check { return Check{ID: id, Level: Fail, Label: label, Fix: fix} }

func plural(n int, one, many string) string {
	if n == 1 {
		return one
	}
	return many
}

// Tools checks the dev tools in tools.json.
func Tools(missing []string, total int) Section {
	if len(missing) > 0 {
		return Section{"Tools", []Check{fail("tools.install", "missing: "+strings.Join(missing, ", "), "spinup tools").run("Install")}}
	}
	return Section{"Tools", []Check{ok("tools.install", fmt.Sprintf("all %d tools in tools.json", total))}}
}

// Network checks Tailscale and how this machine reaches each online peer.
func Network(st tailnet.Status, paths map[string]tailnet.Path, now time.Time) Section {
	s := Section{Title: "Network"}
	if !st.Running {
		s.Checks = append(s.Checks, fail("network.connection", "Tailscale: "+orNot(st.BackendState), "spinup setup <name>").repair())
		return s
	}
	s.Checks = append(s.Checks, ok("network.connection", fmt.Sprintf("Tailscale running as %s %s", st.Self.Name, st.Self.IP)))
	for _, n := range st.Machines() {
		switch {
		case n.Expired:
			s.Checks = append(s.Checks, fail("network.login-expiry", n.Name+": Tailscale login expired", "log in on "+n.Name+": tailscale up").do(Open, "Open Tailscale", adminMachine(n)))
		case !n.KeyExpiry.IsZero():
			days := int(n.KeyExpiry.Sub(now).Hours() / 24)
			label := fmt.Sprintf("%s: Tailscale login expires in %d days", n.Name, days)
			check := ok("network.login-expiry", label)
			if days <= loginExpirySoon {
				check = warn("network.login-expiry", label, adminMachine(n)+" > ... > Disable key expiry")
			}
			s.Checks = append(s.Checks, check.do(Open, "Turn Off Expiry", adminMachine(n)))
		}
	}
	if len(st.CertDomains) == 0 {
		s.Checks = append(s.Checks, warn("network.certificates", "Tailscale HTTPS certificates are off, so `tailscale serve` and T3 Code's pairing hang",
			"https://login.tailscale.com/admin/dns > HTTPS Certificates > Enable").do(Open, "Turn On", adminDNS))
	}
	if !st.MagicDNS {
		s.Checks = append(s.Checks, warn("network.dns", "MagicDNS is off, so machine names don't resolve", "https://login.tailscale.com/admin/dns > Enable MagicDNS").do(Open, "Turn On", adminDNS))
	}
	for _, p := range st.Peers {
		path, asked := paths[p.Name]
		switch {
		case !p.Online:
			s.Checks = append(s.Checks, ok("network.path", p.Name+": offline"))
		case !asked:
		case path.Kind == tailnet.Relay:
			s.Checks = append(s.Checks, warn("network.path", p.Name+": "+path.String(), "slower; a strict NAT or firewall blocks the direct path").do(Open, "Learn More", "https://tailscale.com/kb/1257/connection-types"))
		default:
			s.Checks = append(s.Checks, ok("network.path", p.Name+": "+path.String()))
		}
	}
	return s
}

// Service is what doctor knows about the accounts service on this machine.
type Service struct {
	Installed bool
	Report    *api.Report // nil when the service doesn't answer
	Problem   string      // why it doesn't answer
	// ProxyVersion and ProxyLatest are empty when unknown.
	ProxyVersion, ProxyLatest string
	// LoginOnly is set when the service runs only while the user is logged in (a macOS LaunchAgent).
	LoginOnly bool
}

// Accounts checks the accounts service.
func Accounts(svc Service, port int) Section {
	s := Section{Title: "Accounts"}
	switch {
	case !svc.Installed:
		s.Checks = append(s.Checks, fail("accounts.setup", "the accounts service isn't set up here", "spinup setup <name>").do(Page, "Set Up", "/"))
		return s
	case svc.Report == nil:
		s.Checks = append(s.Checks, fail("accounts.service", "the accounts service doesn't answer: "+svc.Problem, "spinup setup (repairs it)").do(Run, "Restart", "spinup restart"))
		return s
	}
	r := *svc.Report
	switch {
	case r.Leading && !r.ProxyRunning:
		s.Checks = append(s.Checks, fail("accounts.holder", "held here, but CLIProxyAPI isn't running", "see spinup.log; spinup setup repairs it").repair())
	case r.Leading:
		s.Checks = append(s.Checks, ok("accounts.holder", "held here"))
	case r.Recovering:
		s.Checks = append(s.Checks, warn("accounts.holder", "coming back to this machine by themselves", r.Waiting))
	case r.Waiting != "":
		s.Checks = append(s.Checks, warn("accounts.holder", "nobody holds them: "+r.Waiting, "spinup status").do(Page, "Show Accounts", "/accounts"))
	case r.Leader != "":
		s.Checks = append(s.Checks, ok("accounts.holder", "held by "+r.Leader))
	default:
		s.Checks = append(s.Checks, warn("accounts.holder", "nobody holds them yet", "start the hub, or spinup status").do(Page, "Choose Main Machine", "/machines"))
	}
	if r.Leading {
		s.Checks = append(s.Checks, loginsCheck(r, port))
	}
	if svc.LoginOnly {
		s.Checks = append(s.Checks, warn("accounts.startup", "macOS runs the service only while you are logged in, so this machine holds the accounts only then",
			"make an always-on Linux or Windows machine the hub or a standby, or stay logged in").do(Page, "Choose Main Machine", "/machines"))
	}
	if svc.ProxyLatest != "" && svc.ProxyVersion != "" && svc.ProxyLatest != svc.ProxyVersion {
		s.Checks = append(s.Checks, warn("accounts.proxy-version", fmt.Sprintf("CLIProxyAPI %s, latest is %s", svc.ProxyVersion, svc.ProxyLatest), "spinup update").run("Update"))
	}
	return s
}

func loginsCheck(r api.Report, port int) Check {
	counts := map[string]int{}
	var kinds []string
	for _, a := range r.Accounts {
		kind := a.Type
		if kind == "" {
			kind = "other"
		}
		if counts[kind] == 0 {
			kinds = append(kinds, kind)
		}
		counts[kind]++
	}
	if len(r.Accounts) == 0 {
		return warn("accounts.logins", "no logins yet", fmt.Sprintf("add accounts: http://localhost:%d/management.html > OAuth Login", port)).do(Page, "Add Accounts", "/proxy")
	}
	sort.Strings(kinds)
	parts := make([]string, len(kinds))
	for i, k := range kinds {
		parts[i] = fmt.Sprintf("%d %s", counts[k], k)
	}
	return ok("accounts.logins", "logins: "+strings.Join(parts, ", "))
}

// Agents checks the skills and the agent config against spinup's data and your library.
func Agents(notInstalled, unlisted, drifted []string, listed int) Section {
	s := Section{Title: "Agents"}
	var problems []string
	if len(notInstalled) > 0 {
		problems = append(problems, "missing "+strings.Join(notInstalled, ", "))
	}
	if len(unlisted) > 0 {
		problems = append(problems, "unlisted "+strings.Join(unlisted, ", "))
	}
	if len(problems) > 0 {
		s.Checks = append(s.Checks, fail("agents.skills", "skills: "+strings.Join(problems, "; "), "spinup skills sync").run("Fix"))
	} else {
		s.Checks = append(s.Checks, ok("agents.skills", fmt.Sprintf("skills: %d installed, none extra", listed)))
	}
	if len(drifted) > 0 {
		s.Checks = append(s.Checks, fail("agents.config", fmt.Sprintf("%d agent config %s out of date: %s", len(drifted),
			plural(len(drifted), "file is", "files are"), strings.Join(drifted, ", ")), "spinup agents").run("Update"))
	} else {
		s.Checks = append(s.Checks, ok("agents.config", "instructions, subagents and settings are as spinup and your library set them"))
	}
	return s
}

// Update checks whether a newer spinup is out.
func Update(running, latest string) Section {
	if !release.Newer(latest, running) {
		return Section{Title: "spinup", Checks: []Check{ok("spinup.version", "spinup "+running)}}
	}
	return Section{Title: "spinup", Checks: []Check{warn("spinup.version", fmt.Sprintf("spinup %s, latest is %s", running, latest), "spinup update").run("Update")}}
}

// loginExpirySoon is how many days ahead a Tailscale login that ends is worth a warning.
const loginExpirySoon = 21

const adminDNS = "https://login.tailscale.com/admin/dns"

func adminMachine(n tailnet.Node) string { return "https://login.tailscale.com/admin/machines/" + n.IP }

func orNot(state string) string {
	if state == "" {
		return "not installed"
	}
	return state
}
