package doctor

import (
	"fmt"
	"strings"
)

// T3Facts are what the doctor knows about T3 Code here.
type T3Facts struct {
	Installed, App, LinkingOn, NetworkAccess, AwaitsRestart bool
	Linked, StaleQuotaKeys                                  int
	Problem                                                 string
	// Startup is how you chose T3 Code to start here; StartsAsChosen says it does.
	Startup        string
	StartsAsChosen bool
	// Ending are the sign-ins and links that stop working soon unless they are used, each with its days left.
	Ending []string
}

// T3 checks that T3 Code runs at boot and is linked to your other machines.
func T3(f T3Facts) Section {
	s := Section{Title: "T3 Code"}
	if !f.Installed {
		why := "T3 Code isn't installed here"
		if f.App {
			why = "T3 Code's app is here, but not the command line spillup runs it with"
		}
		return Section{"T3 Code", []Check{fail("t3.install", why, "spinup t3 setup").run("Set Up")}}
	}
	s.Checks = append(s.Checks, ok("t3.install", "installed"))
	starts := map[string]string{"service": "its background service starts at boot", "app": "its app opens when you sign in", "off": "it starts only when you open it, as you chose"}[f.Startup]
	if f.StartsAsChosen {
		s.Checks = append(s.Checks, ok("t3.startup", starts))
	} else {
		s.Checks = append(s.Checks, fail("t3.startup", "it isn't set up to start the way you chose: "+starts, "spinup t3 setup").run("Fix"))
	}
	if !f.NetworkAccess {
		s.Checks = append(s.Checks, fail("t3.network", "the T3 Code app answers only this machine, so other machines can't link to it",
			"spinup t3 setup, then restart T3 Code").do(Run, "Fix", "spinup t3 setup"))
	} else if f.AwaitsRestart {
		s.Checks = append(s.Checks, fail("t3.restart", "Network access is on, but T3 Code hasn't restarted since, so other machines can't reach it yet",
			"quit and reopen T3 Code").do(Page, "Open T3 Code", "/t3"))
	}
	if f.StaleQuotaKeys > 0 {
		s.Checks = append(s.Checks, fail("t3.quota-key", "its usage limits read CLIProxyAPI with the API key, which can't read quotas (401)", "spinup t3 setup").run("Fix"))
	}
	if f.LinkingOn {
		s.Checks = append(s.Checks, ok("t3.linking", "linked environments are on"))
	} else {
		s.Checks = append(s.Checks, fail("t3.linking", "linked environments are off, so agents can't hand work to other machines", "spinup t3 setup").run("Fix"))
	}
	if len(f.Ending) > 0 {
		s.Checks = append(s.Checks, warn("t3.expiry", "ending soon unless used: "+strings.Join(f.Ending, ", "), "open T3 Code on it, or link it again").do(Page, "Show Links", "/t3"))
	}
	switch {
	case f.Problem != "":
		s.Checks = append(s.Checks, warn("t3.environments", "couldn't read its links: "+f.Problem, "spinup t3 setup").run("Fix"))
	case f.Linked == 0:
		s.Checks = append(s.Checks, warn("t3.environments", "not linked to any other machine yet", "spinup t3 link").run("Link"))
	default:
		s.Checks = append(s.Checks, ok("t3.environments", "linked to "+plural(f.Linked, "1 machine", fmt.Sprintf("%d machines", f.Linked))))
	}
	return s
}

// ProxyFacts are what the doctor knows about this machine's CLIProxyAPIs.
type ProxyFacts struct {
	// ForeignOnPort: something that isn't spillup answers on spillup's port, such as an old CLIProxyAPI.
	ForeignOnPort bool
	Port          int
	Leading       bool
	Running       bool
	// KeyProblem is why the shared CLIProxyAPI refused spillup's key, when it did.
	KeyProblem   string
	OwnProviders []string
	OwnRunning   bool
}

// Proxy checks the CLIProxyAPIs spillup runs here.
func Proxy(f ProxyFacts) Section {
	s := Section{Title: "CLIProxyAPI"}
	if f.ForeignOnPort {
		s.Checks = append(s.Checks, fail("proxy.port", fmt.Sprintf("another program answers on port %d, where spillup's router belongs — likely an old CLIProxyAPI", f.Port),
			"stop that program, then spinup setup").do(Page, "Find That Program", "/activity"))
	}
	if f.Leading {
		switch {
		case !f.Running:
			s.Checks = append(s.Checks, fail("proxy.service", "this machine holds the accounts, but its CLIProxyAPI isn't running", "spinup restart").run("Restart"))
		case f.KeyProblem != "":
			s.Checks = append(s.Checks, fail("proxy.key", "CLIProxyAPI refused spillup's key: "+f.KeyProblem, "spinup setup").repair())
		default:
			s.Checks = append(s.Checks, ok("proxy.key", "the shared accounts' CLIProxyAPI runs here and accepts spillup's key"))
		}
	}
	if len(f.OwnProviders) > 0 {
		names := strings.Join(f.OwnProviders, ", ")
		if f.OwnRunning {
			s.Checks = append(s.Checks, ok("proxy.own", "this machine's own sign-ins run ("+names+")"))
		} else {
			s.Checks = append(s.Checks, fail("proxy.own", "this machine signs in to "+names+" by itself, but that CLIProxyAPI isn't running", "spinup restart").run("Restart"))
		}
	}
	if len(s.Checks) == 0 {
		s.Checks = append(s.Checks, ok("proxy.service", "nothing runs here: this machine uses the holder's CLIProxyAPI"))
	}
	return s
}
