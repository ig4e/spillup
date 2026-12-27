package main

import (
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"time"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/leadership"
	"github.com/darkyeg/spinup/internal/release"
	"github.com/darkyeg/spinup/internal/sysproc"
	"github.com/darkyeg/spinup/internal/t3code"
	"github.com/darkyeg/spinup/internal/webui"
)

// autoUpdateEvery is how often the service looks for a new spillup release.
const autoUpdateEvery = 6 * time.Hour

func (cliBackend) UpdateState(ctx context.Context) webui.Update {
	cfg, _ := config.Load()
	_, err := t3code.Find()
	return webui.Update{T3: err == nil, Current: version, Latest: latestVersion(ctx, releases), Auto: cfg.AutoUpdate, System: pendingSystemUpdates(ctx), SystemManaged: systemManaged()}
}

// UpdateSystem runs a full system update as a dashboard task, which asks for your password.
func (cliBackend) UpdateSystem(actionID string) error {
	return startTask([]string{"update", "--system"}, actionID)
}

// UpdateProgress tells how an update goes, or how the last one ended.
func (cliBackend) UpdateProgress() webui.UpdateProgress {
	r, _ := readUpdateRecord()
	return r.shown(time.Now())
}

// StartUpdate updates everything but T3 Code, whose restart stops the agents running in it, unless t3 asks for it.
func (cliBackend) StartUpdate(t3 bool) error {
	if version == "dev" {
		return errors.New("this spillup was built from source; update it with git pull and go build")
	}
	if r, ok := readUpdateRecord(); ok && r.running(time.Now()) {
		return nil
	}
	first := tellUpdate()
	first.at(0, 0, "Starting")
	var args []string
	if !t3 {
		args = append(args, "--leave-t3")
	}
	if err := startDetachedUpdate(args...); err != nil {
		first.end([]string{"spillup: " + err.Error()})
		return err
	}
	first.leave()
	return nil
}

func (cliBackend) SetAutoUpdate(auto bool) error {
	cfg, err := config.Load()
	if err != nil {
		return errNotInstalled
	}
	cfg.AutoUpdate = auto
	return config.Save(cfg)
}

func (cliBackend) SetAccess(devices, terminals bool) error {
	cfg, err := config.Load()
	if err != nil {
		return errNotInstalled
	}
	policy := cfg.AccessPolicy()
	flip := func(c access.Capability, on bool) {
		switch {
		case !on:
			policy[c] = access.Off
		case policy[c] == access.Off:
			policy[c] = access.Trust
		}
	}
	flip(access.Dashboard, devices)
	flip(access.Terminal, terminals)
	cfg.SetAccessPolicy(policy)
	return config.Save(cfg)
}

func (cliBackend) SetAccessPolicy(p access.Policy) error {
	cfg, err := config.Load()
	if err != nil {
		return errNotInstalled
	}
	cfg.SetAccessPolicy(p)
	return config.Save(cfg)
}

// startDetachedUpdate runs `spinup update` outside the service, which the update restarts.
func startDetachedUpdate(args ...string) error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return sysproc.StartDetached(filepath.Join(config.StateDir(), "update.log"), exe, append([]string{"update"}, args...)...)
}

// keepUpdated installs new releases while config.json allows it, trying each version once per run so a
// failing update doesn't repeat every few hours.
func keepUpdated(ctx context.Context, logger *log.Logger) {
	if version == "dev" {
		return
	}
	tried := ""
	for sleepCtx(ctx, 10*time.Minute); ctx.Err() == nil; sleepCtx(ctx, autoUpdateEvery) {
		cfg, err := config.Load()
		if err != nil || !cfg.AutoUpdate {
			continue
		}
		rel, err := release.Latest(ctx, releases)
		if err != nil || !release.Newer(rel.Version, version) || rel.Version == tried {
			continue
		}
		if err := autoUpdateReady(cfg); err != nil {
			logger.Printf("deferring automatic update: %v", err)
			continue
		}
		tried = rel.Version
		logger.Printf("updating spillup %s → %s", version, rel.Version)
		if err := startDetachedUpdate("--auto"); err != nil {
			logger.Printf("update: %v", err)
		}
	}
}

// RestartService restarts the accounts service from the dashboard it hosts, from outside it, since the
// restart ends the process serving this request.
func (cliBackend) RestartService() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	return sysproc.StartDetached(filepath.Join(config.StateDir(), "restart.log"), exe, "restart")
}

func autoUpdateReady(cfg config.Config) error {
	r, err := localService(cfg, "").report()
	if err != nil {
		return err
	}
	return autoUpdateHealth(r)
}

func autoUpdateHealth(r api.Report) error {
	if r.Starting || r.InFlight > 0 {
		return errors.New("the account holder is starting or serving requests")
	}
	if !r.Leading {
		return nil
	}
	if !r.HubOnly && r.ProxyRunning {
		for _, p := range r.Peers {
			if p.Hold.CanHold() && p.State == leadership.Synced && p.Epoch == r.Epoch {
				return nil
			}
		}
	}
	return errors.New("the active account holder needs a synced standby or a manual maintenance update")
}
