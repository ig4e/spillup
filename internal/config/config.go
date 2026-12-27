// Package config holds this machine's spinup settings and where spinup keeps its files.
package config

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/atomicfile"
)

// Hold says whether this machine may hold the accounts. Every machine uses them.
type Hold string

const (
	HoldNever   Hold = "never"
	HoldStandby Hold = "standby" // takes the accounts while the hub is gone
	HoldHub     Hold = "hub"     // holds the accounts whenever it is up
)

// CanHold reports whether the machine may run the accounts.
func (h Hold) CanHold() bool { return h == HoldStandby || h == HoldHub }

func (h Hold) known() bool { return h == HoldNever || h.CanHold() }

type Config struct {
	Hold Hold `json:"hold"`
	// Port serves localhost and, on machines that can hold, the Tailscale address.
	Port int `json:"port"`
	// ProxyPort is CLIProxyAPI's own port, on 127.0.0.1 only.
	ProxyPort            int    `json:"proxy_port"`
	FailoverAfterSeconds int    `json:"failover_after_seconds"`
	AutoFailback         bool   `json:"auto_failback"`
	ProxyDir             string `json:"proxy_dir"`
	AuthDir              string `json:"auth_dir"`
	// Tailscale is the tailscale CLI; empty means search for it.
	Tailscale string `json:"tailscale,omitempty"`
	// Repo is the spinup checkout setup ran from; empty means the data built into the binary.
	Repo string `json:"repo,omitempty"`
	// Library is your library, which the service shares with your other machines.
	Library string `json:"library,omitempty"`
	// Home is your home folder, for a service started at boot without one.
	Home string `json:"home,omitempty"`
	// OwnModels are the model families this machine serves with its own logins, never the shared accounts.
	OwnModels []string `json:"own_models,omitempty"`
	// OwnProxyPort is the CLIProxyAPI that holds this machine's own logins, on 127.0.0.1 only.
	OwnProxyPort int `json:"own_proxy_port"`
	// AutoUpdate lets the service install new spillup releases by itself.
	AutoUpdate bool `json:"auto_update"`
	// HubOnly keeps the logins on the hub alone: standbys hold no copies and never take over by themselves.
	// The hub decides it; the others remember what it last said.
	HubOnly bool `json:"hub_only,omitempty"`
	// LegacyKeys are API keys this machine's tools used with an earlier CLIProxyAPI; the router swaps
	// them for the fleet's key, so those tools keep working unchanged.
	LegacyKeys []string `json:"legacy_keys,omitempty"`
	// LegacyManagementKeys are management keys of that earlier CLIProxyAPI; the router swaps them for the
	// fleet's dashboard password on CLIProxyAPI's management paths, where this machine has it.
	LegacyManagementKeys []string `json:"legacy_management_keys,omitempty"`
	// RemotePort is moonlight-web's, the browser remote desktop client, on 127.0.0.1 only.
	RemotePort int `json:"remote_port"`
	// UIPort is where the service hosts the dashboard, on 127.0.0.1 only; 0 turns it off.
	UIPort int `json:"ui_port"`
	// DeviceAccess also serves the dashboard on the Tailscale address, at UIPort, to devices signed in to
	// your own Tailscale account, such as your phone.
	DeviceAccess bool `json:"device_access"`
	// DeviceHTTPS serves that dashboard with a certificate from Tailscale too, which puts this machine's name in
	// public certificate logs.
	DeviceHTTPS bool `json:"device_https,omitempty"`
	// Terminals lets the dashboard, here or on your other devices, open a shell on this machine.
	Terminals bool `json:"terminals"`
	// Access is how each thing your other devices can do here is allowed; read it through AccessPolicy.
	Access access.Policy `json:"access,omitempty"`
	// T3Startup is how you chose T3 Code to start here (t3code.Startup); empty means its background service.
	T3Startup string `json:"t3_startup,omitempty"`
	// OwnAuthDir keeps this machine's own logins; nothing syncs it, so no other machine refreshes them.
	OwnAuthDir string `json:"own_auth_dir"`
}

// FailoverAfter is how long Tailscale must report the leader offline before another machine leads.
func (c Config) FailoverAfter() time.Duration {
	return time.Duration(c.FailoverAfterSeconds) * time.Second
}

// AccessPolicy is Access with the two older switches applied: DeviceAccess and Terminals, when off, win. Files
// follow terminals until they get a mode of their own, since a shell could already read and write them.
func (c Config) AccessPolicy() access.Policy {
	p := access.Policy{}
	for _, capability := range access.Capabilities {
		p[capability] = c.Access.Mode(capability)
	}
	if !c.DeviceAccess {
		p[access.Dashboard] = access.Off
	}
	if !c.Terminals {
		p[access.Terminal] = access.Off
		if _, chosen := c.Access[access.Files]; !chosen {
			p[access.Files] = access.Off
		}
	}
	return p
}

// SetAccessPolicy keeps the modes, and the older switches in step with them.
func (c *Config) SetAccessPolicy(p access.Policy) {
	c.Access = p
	c.DeviceAccess = p.Mode(access.Dashboard) != access.Off
	c.Terminals = p.Mode(access.Terminal) != access.Off
}

func (c Config) ProxyExe() string {
	if runtime.GOOS == "windows" {
		return filepath.Join(c.ProxyDir, "cli-proxy-api.exe")
	}
	return filepath.Join(c.ProxyDir, "cli-proxy-api")
}

func (c Config) ProxyConfig() string { return filepath.Join(c.ProxyDir, "config.yaml") }

func (c Config) OwnProxyConfig() string { return filepath.Join(c.ProxyDir, "config-own.yaml") }

// RemovedDir keeps logins that disappeared from the leader; they are never deleted.
func (c Config) RemovedDir() string { return c.AuthDir + "-removed" }

// StateDir holds config.json, state.json, the log and spinup's own binary.
func StateDir() string {
	if dir := os.Getenv("SPINUP_HOME"); dir != "" {
		return dir
	}
	if runtime.GOOS == "windows" {
		return filepath.Join(os.Getenv("LOCALAPPDATA"), "spinup")
	}
	return filepath.Join(home(), ".local", "share", "spinup")
}

func Path() string { return filepath.Join(StateDir(), "config.json") }

// Defaults is a fresh machine's configuration.
func Defaults() Config {
	return Config{
		Hold:                 HoldNever,
		Port:                 8317,
		ProxyPort:            8327,
		FailoverAfterSeconds: 180,
		AutoFailback:         true,
		ProxyDir:             defaultProxyDir(),
		AuthDir:              filepath.Join(home(), ".cli-proxy-api"),
		OwnProxyPort:         8328,
		UIPort:               8320,
		RemotePort:           8322,
		AutoUpdate:           true,
		DeviceAccess:         true,
		Terminals:            true,
		OwnAuthDir:           filepath.Join(home(), ".cli-proxy-api-own"),
	}
}

func defaultProxyDir() string {
	switch runtime.GOOS {
	case "windows":
		return filepath.Join(os.Getenv("LOCALAPPDATA"), "CLIProxyAPI")
	case "darwin":
		return filepath.Join(home(), "Library", "Application Support", "CLIProxyAPI")
	}
	return filepath.Join(home(), ".local", "share", "cliproxyapi")
}

// minFailoverAfter is the shortest safe failover time: a machine may need up to two minutes to notice it lost
// Tailscale (its control client's watchdog), then stops ten seconds later; the rest is margin.
const minFailoverAfter = 150 * time.Second

var ErrNotInstalled = errors.New("spinup isn't installed on this machine: run `spinup setup <name>`")

// Load reads config.json over the defaults.
func Load() (Config, error) {
	c := Defaults()
	data, err := os.ReadFile(Path())
	if errors.Is(err, os.ErrNotExist) {
		return c, ErrNotInstalled
	}
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(data, &c); err != nil {
		return c, fmt.Errorf("%s: %w", Path(), err)
	}
	if !c.Hold.known() {
		return c, fmt.Errorf("%s: unknown hold %q", Path(), c.Hold)
	}
	if c.FailoverAfter() < minFailoverAfter {
		return c, fmt.Errorf("%s: failover_after_seconds must be at least %d, or two machines could hold the accounts at once",
			Path(), int(minFailoverAfter.Seconds()))
	}
	return c, nil
}

func Save(c Config) error {
	data, _ := json.MarshalIndent(c, "", "  ")
	return atomicfile.Write(Path(), append(data, '\n'), 0o600)
}

func home() string {
	dir, err := os.UserHomeDir()
	if err != nil {
		panic("no home folder: " + err.Error())
	}
	return dir
}
