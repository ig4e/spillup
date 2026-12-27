package main

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime"
	"time"

	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/doctor"
	"github.com/darkyeg/spinup/internal/library"
	"github.com/darkyeg/spinup/internal/logins"
	"github.com/darkyeg/spinup/internal/mcp"
	"github.com/darkyeg/spinup/internal/proxy"
	"github.com/darkyeg/spinup/internal/skills"
	"github.com/darkyeg/spinup/internal/tailnet"
	"github.com/darkyeg/spinup/internal/webui"
)

// cliBackend gives the dashboard what the commands use, read fresh on every call.
type cliBackend struct{}

func (cliBackend) Facts() webui.Facts {
	cfg, err := config.Load()
	f := webui.Facts{Installed: err == nil, Config: cfg, Version: version, OS: runtime.GOOS}
	if f.Installed && cfg.Hold.CanHold() {
		s, err := config.LoadSecrets(cfg)
		f.CanManage = err == nil && s.ManagementPassword != ""
	}
	return f
}

func (cliBackend) Report(context.Context) (api.Report, error) {
	cfg, err := config.Load()
	if err != nil {
		return api.Report{}, err
	}
	return localService(cfg, "").report()
}

func (cliBackend) SharedQuotas(ctx context.Context, fresh bool) (api.QuotaSummary, error) {
	var summary api.QuotaSummary
	cfg, err := config.Load()
	if err != nil {
		return summary, errNotInstalled
	}
	secrets, err := config.LoadSecrets(cfg)
	if err != nil {
		return summary, errors.New("the fleet API key is unavailable on this machine")
	}
	l := localService(cfg, "")
	l.client.APIKey = secrets.APIKey
	ctx, cancel := context.WithTimeout(ctx, 21*time.Second)
	defer cancel()
	err = l.client.Get(ctx, l.base+api.QuotasPath(fresh), &summary)
	if api.WasRefused(err) {
		return summary, err
	}
	if err != nil {
		return summary, errors.New("this machine's Spillup service did not return a quota summary")
	}
	return summary, nil
}

func (cliBackend) Tailnet(ctx context.Context) (tailnet.Status, error) {
	cfg, _ := config.Load()
	return tailnet.CLI{Bin: cfg.Tailscale}.Status(ctx)
}

func (cliBackend) Doctor(ctx context.Context) []doctor.Section { return doctorSections(ctx) }

func (cliBackend) Keys() (config.Secrets, error) {
	cfg, err := config.Load()
	if err != nil {
		return config.Secrets{}, err
	}
	return config.LoadSecrets(cfg)
}

func (cliBackend) HandOff(to string) error {
	return withKeyedService(func(l local) error { return l.handOff(to) })
}

func (cliBackend) TakeOver() error { return withKeyedService(local.takeOver) }

func (cliBackend) MakeMain(machine string) error {
	return withKeyedService(func(l local) error { return l.makeMain(machine) })
}

func (cliBackend) RestartProxy() error { return withKeyedService(local.restartProxy) }

func (cliBackend) OwnLogins() ([]logins.Summary, error) {
	cfg, err := config.Load()
	if err != nil {
		return nil, err
	}
	return logins.Summarize(cfg.OwnAuthDir), nil
}

func (cliBackend) SetOwn(ctx context.Context, families []string) error {
	cfg, err := config.Load()
	if errors.Is(err, config.ErrNotInstalled) {
		return errNotInstalled
	}
	if err != nil {
		return err
	}
	s, err := config.LoadSecrets(cfg)
	if err != nil {
		return err
	}
	if len(families) > 0 {
		if err := installProxy(ctx, cfg); err != nil {
			return err
		}
	}
	l := localService(cfg, "")
	l.client.APIKey = s.APIKey
	return l.setOwn(families)
}

func (cliBackend) OwnManagement() (proxy.Management, error) {
	cfg, err := config.Load()
	if err != nil {
		return proxy.Management{}, err
	}
	s, err := config.LoadSecrets(cfg)
	if err != nil {
		return proxy.Management{}, err
	}
	return proxy.Management{Port: cfg.OwnProxyPort, Key: s.APIKey}, nil
}

// Panel is a CLIProxyAPI that spillup itself runs, never just whatever answers on a port: a different
// proxy there, such as an old standalone CLIProxyAPI, would be sent a key it doesn't know until it bans
// this machine.
func (cliBackend) Panel(target string) (webui.Panel, error) {
	cfg, err := config.Load()
	if err != nil {
		return webui.Panel{}, errNotInstalled
	}
	s, err := config.LoadSecrets(cfg)
	if err != nil {
		return webui.Panel{}, err
	}
	rep, err := localService(cfg, "").report()
	if err != nil {
		return webui.Panel{}, fmt.Errorf("spillup's accounts service isn't answering on port %d: is another program, such as an old CLIProxyAPI, using it? Stop that program, then run `spinup setup` again", cfg.Port)
	}
	switch target {
	case "own":
		if !rep.OwnRunning {
			return webui.Panel{}, errors.New("this machine's own CLIProxyAPI isn't running: turn on a separate sign-in under Accounts first")
		}
		return webui.Panel{Port: cfg.OwnProxyPort, Key: s.APIKey}, nil
	case "shared":
		if s.ManagementPassword == "" {
			return webui.Panel{}, errors.New("only the main machine and standbys keep the password for the shared accounts' dashboard")
		}
		if !rep.Leading {
			return webui.Panel{}, sharedPanelAway(rep)
		}
		return webui.Panel{Port: cfg.ProxyPort, Key: s.ManagementPassword}, nil
	}
	return webui.Panel{}, fmt.Errorf("no CLIProxyAPI called %q", target)
}

// sharedPanelAway says where the shared accounts' CLIProxyAPI is while this machine doesn't run it. The last
// leader is often this machine itself, taking the accounts back after a stop.
func sharedPanelAway(rep api.Report) error {
	switch {
	case rep.Recovering || rep.Starting || rep.Leader == rep.Name && rep.Leader != "":
		return &webui.PanelReturning{Why: rep.Waiting}
	case rep.Leader == "":
		return errors.New("no machine holds the accounts right now, so there is no shared CLIProxyAPI to show")
	}
	return &webui.PanelElsewhere{Machine: rep.Leader}
}

func (cliBackend) MCP() mcp.Manager {
	return mcp.Manager{Library: library.Here(), State: config.StateDir(), Launcher: mcpLauncher}
}
func (cliBackend) Skills() skills.Manager { return skillManager(repoData()) }

func (cliBackend) CatchUpLibrary() { catchUpLibrary() }

var errNotInstalled = errors.New("spinup isn't set up on this machine yet: run `spinup setup <name>` first")

func withKeyedService(do func(local) error) error {
	l, err := keyedLocalService()
	if errors.Is(err, config.ErrNotInstalled) {
		return errNotInstalled
	}
	if err != nil {
		return err
	}
	return do(l)
}

// knownApps are the AI apps whose hints the dashboard tailors: each found on PATH by its command.
var knownApps = []struct{ id, name, command string }{
	{"claude", "Claude Code", "claude"},
	{"codex", "Codex", "codex"},
	{"t3", "T3 Code", "t3"},
	{"gemini", "Gemini CLI", "gemini"},
	{"opencode", "OpenCode", "opencode"},
	{"cursor", "Cursor Agent", "cursor-agent"},
	{"amp", "Amp", "amp"},
	{"droid", "Factory Droid", "droid"},
	{"ccp", "ccp (Claude Code with the shared accounts)", "ccp"},
}

func (cliBackend) Apps() []webui.App {
	out := make([]webui.App, 0, len(knownApps))
	for _, a := range knownApps {
		_, err := exec.LookPath(a.command)
		out = append(out, webui.App{ID: a.id, Name: a.name, Installed: err == nil})
	}
	return out
}
