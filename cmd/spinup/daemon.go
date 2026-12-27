package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/darkyeg/spinup/internal/agentconfig"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/library"
	"github.com/darkyeg/spinup/internal/packages"
	"github.com/darkyeg/spinup/internal/proxy"
	"github.com/darkyeg/spinup/internal/service"
	"github.com/darkyeg/spinup/internal/skills"
	"github.com/darkyeg/spinup/internal/source"
	"github.com/darkyeg/spinup/internal/tailnet"
	"github.com/darkyeg/spinup/internal/webui"
)

type daemonCmd struct {
	Home string `help:"The state folder; boot tasks may start without the usual environment."`
}

func (c daemonCmd) Run() error {
	if c.Home != "" {
		os.Setenv("SPINUP_HOME", c.Home)
	}
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	logger, closeLog, err := openLog()
	if err != nil {
		return err
	}
	defer closeLog()

	secrets, err := config.LoadSecrets(cfg)
	if err != nil {
		return fmt.Errorf("%w (run spinup setup again)", err)
	}
	restoreHome(cfg.Home)
	adoptLegacyKeys(&cfg, secrets)
	o := service.Options{Config: cfg, Secrets: secrets, Tailnet: tailnet.CLI{Bin: cfg.Tailscale}, Log: logger, Version: version, SaveConfig: saveServiceSettings}
	shareLibrary(&o, cfg, logger)
	if cfg.Hold.CanHold() {
		if err := withProxy(&o, cfg, logger); err != nil {
			return err
		}
	}
	withOwnProxy(&o, cfg, logger)
	if token, err := uiToken(); err == nil {
		o.Dashboard = webui.New(cliBackend{}, token).BridgeHandler()
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	promptAtDesktop(logger)
	go hostDashboard(ctx, cfg.UIPort, logger)
	go hostDeviceDashboard(ctx, cfg.UIPort, logger)
	go keepT3Linked(ctx, logger)
	go keepHealthHistory(ctx, cfg, logger)
	go keepUpdated(ctx, logger)
	go keepRemoteWeb(ctx, logger)
	go keepSSH(ctx, logger)
	if err := service.New(o).Run(ctx); err != nil {
		logger.Printf("stopped: %v", err)
		return err
	}
	return nil
}

// shareLibrary shares your library with your other machines and installs one that arrives from them.
func shareLibrary(o *service.Options, cfg config.Config, logger *log.Logger) {
	repo := source.Find(cfg.Repo)
	lib := library.Here()
	if cfg.Library != "" {
		lib = library.At(cfg.Library)
	}
	o.Library = lib
	o.ApplyLibrary = func(ctx context.Context) error {
		_, skillsErr := skills.New(repo, lib, logger.Printf).Offline().Sync(ctx)
		_, agentsErr := agentconfig.Install(agentconfig.Sources{Spinup: repo, Yours: lib}, agentconfig.HostHomes())
		_, packagesErr := packages.New(lib, packages.HostTargets()).Sync(ctx)
		return errors.Join(skillsErr, agentsErr, packagesErr)
	}
}

// restoreHome gives a service started at boot without a home folder the one setup saw.
func restoreHome(home string) {
	if _, err := os.UserHomeDir(); err == nil || home == "" {
		return
	}
	os.Setenv("HOME", home)
	os.Setenv("USERPROFILE", home)
}

func withProxy(o *service.Options, cfg config.Config, logger *log.Logger) error {
	if !proxy.Installed(cfg) {
		return fmt.Errorf("CLIProxyAPI isn't in %s (run spinup setup again)", cfg.ProxyDir)
	}
	o.Proxy = &proxy.Runner{Exe: cfg.ProxyExe(), Dir: cfg.ProxyDir, Config: cfg.ProxyConfig(), Port: cfg.ProxyPort, Log: logger}
	o.PrepareProxy = func() error { return proxy.WriteConfig(cfg, o.Secrets) }
	return nil
}

// saveServiceSettings keeps what the service changed (its hold, its own logins) in config.json, over
// whatever the dashboard or a command saved there meanwhile.
func saveServiceSettings(c config.Config) error {
	stored, err := config.Load()
	if err != nil {
		return config.Save(c)
	}
	stored.Hold, stored.OwnModels, stored.HubOnly = c.Hold, c.OwnModels, c.HubOnly
	return config.Save(stored)
}

// withOwnProxy gives the service the CLIProxyAPI for this machine's own logins; it runs only while
// config.json names model families for it.
func withOwnProxy(o *service.Options, cfg config.Config, logger *log.Logger) {
	o.OwnProxy = &proxy.Runner{Exe: cfg.ProxyExe(), Dir: cfg.ProxyDir, Config: cfg.OwnProxyConfig(), Port: cfg.OwnProxyPort, Log: logger}
	o.PrepareOwnProxy = func() error {
		if !proxy.Installed(cfg) {
			return fmt.Errorf("CLIProxyAPI isn't in %s yet: turn own logins on from `spinup ui`, which installs it", cfg.ProxyDir)
		}
		return proxy.WriteOwnConfig(cfg, o.Secrets)
	}
}

// openLog appends to spinup.log in the state folder, starting a new file past 5 MB.
func openLog() (*log.Logger, func(), error) {
	path := filepath.Join(config.StateDir(), "spinup.log")
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, nil, err
	}
	if fi, err := os.Stat(path); err == nil && fi.Size() > 5<<20 {
		_ = os.Rename(path, path+".1")
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, nil, err
	}
	return log.New(io.MultiWriter(f, os.Stderr), "", log.LstdFlags), func() { f.Close() }, nil
}
