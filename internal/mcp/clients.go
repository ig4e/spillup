package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"slices"

	"github.com/darkyeg/spinup/internal/atomicfile"
	"github.com/darkyeg/spinup/internal/host"
	"github.com/darkyeg/spinup/internal/jsonedit"
)

// client is an AI tool whose user settings file lists its MCP servers. Claude Code and Codex aren't among them:
// they have commands of their own for it.
type client struct {
	name string
	// section is the settings file's object of servers.
	section string
	path    func() string
	// programs are what the tool is called on PATH; any of them, or its settings file, shows it's installed.
	programs []string
	local    func(exe string, args []string) map[string]any
	remote   func(url string) map[string]any
}

var clients = []client{
	{
		name: "cursor", section: "mcpServers", programs: []string{"cursor", "cursor-agent"},
		path:   func() string { return filepath.Join(host.Home(), ".cursor", "mcp.json") },
		local:  func(exe string, args []string) map[string]any { return map[string]any{"command": exe, "args": args} },
		remote: func(url string) map[string]any { return map[string]any{"url": url} },
	},
	{
		// VS Code's Copilot reads the same file as Copilot's own command.
		name: "copilot", section: "mcpServers", programs: []string{"copilot", "code"},
		path: func() string { return filepath.Join(host.Home(), ".copilot", "mcp-config.json") },
		local: func(exe string, args []string) map[string]any {
			return map[string]any{"type": "stdio", "command": exe, "args": args, "tools": []string{"*"}}
		},
		remote: func(url string) map[string]any {
			return map[string]any{"type": "http", "url": url, "tools": []string{"*"}}
		},
	},
	{
		name: "gemini", section: "mcpServers", programs: []string{"gemini"},
		path:   func() string { return filepath.Join(host.Home(), ".gemini", "settings.json") },
		local:  func(exe string, args []string) map[string]any { return map[string]any{"command": exe, "args": args} },
		remote: func(url string) map[string]any { return map[string]any{"httpUrl": url} },
	},
	{
		name: "opencode", section: "mcp", programs: []string{"opencode"}, path: openCodePath,
		local: func(exe string, args []string) map[string]any {
			return map[string]any{"type": "local", "command": append([]string{exe}, args...), "enabled": true}
		},
		remote: func(url string) map[string]any { return map[string]any{"type": "remote", "url": url, "enabled": true} },
	},
}

func openCodePath() string {
	dir := os.Getenv("XDG_CONFIG_HOME")
	if !filepath.IsAbs(dir) {
		dir = filepath.Join(host.Home(), ".config")
	}
	path := filepath.Join(dir, "opencode", "opencode.json")
	if _, err := os.Stat(path); errors.Is(err, os.ErrNotExist) {
		if _, err := os.Stat(path + "c"); err == nil {
			return path + "c"
		}
	}
	return path
}

func clientOf(target string) (client, bool) {
	i := slices.IndexFunc(clients, func(c client) bool { return c.name == target })
	if i < 0 {
		return client{}, false
	}
	return clients[i], true
}

func (c client) installed() bool {
	if _, err := os.Stat(c.path()); err == nil {
		return true
	}
	return slices.ContainsFunc(c.programs, func(name string) bool {
		_, err := exec.LookPath(name)
		return err == nil
	})
}

func (c client) entry(d Definition, exe string) map[string]any {
	if d.Transport == "http" {
		return c.remote(d.URL)
	}
	return c.local(exe, []string{"mcp", "run", d.Name, c.name})
}

func (c client) open(alias string) (nativeConfig, error) {
	path := c.path()
	if !filepath.IsAbs(path) {
		return nativeConfig{}, errNativeRead
	}
	text, current, err := c.read(path, alias)
	if err != nil {
		return nativeConfig{}, err
	}
	apply := func(_ context.Context, entry map[string]any) error {
		// Someone may have saved the file while the change was being decided.
		now, _, err := c.read(path, alias)
		if err != nil {
			return err
		}
		if !bytes.Equal(now, text) {
			return errCollision
		}
		var next []byte
		if entry == nil {
			next, err = jsonedit.Remove(text, c.section, alias)
		} else {
			next, err = jsonedit.Set(text, c.section, alias, entry)
		}
		if err != nil {
			return errNativeRead
		}
		if atomicfile.WriteManaged(path, next, 0o600) != nil {
			return errNativeWrite
		}
		return nil
	}
	return nativeConfig{current: current, apply: apply}, nil
}

func (c client) read(path, alias string) (text []byte, entry json.RawMessage, err error) {
	info, err := os.Stat(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil, nil
	}
	if err != nil || info.Size() > maxNativeJSON {
		return nil, nil, errNativeRead
	}
	if text, err = os.ReadFile(path); err != nil {
		return nil, nil, errNativeRead
	}
	if entry, err = jsonedit.Get(text, c.section, alias); err != nil {
		return nil, nil, errNativeRead
	}
	return text, entry, nil
}
