// Package agentconfig keeps the Claude Code and Codex configuration on this machine in step with spinup's and yours.
package agentconfig

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/darkyeg/spinup/internal/host"
	"github.com/darkyeg/spinup/internal/library"
	"github.com/darkyeg/spinup/internal/source"
	"github.com/darkyeg/spinup/internal/t3code"
)

const (
	instructionsFile = "AGENTS.md"
	subagentsDir     = "agents/claude/agents"
	claudeSettings   = "agents/claude/settings.json"
	codexSettings    = "agents/codex/config.toml"
)

// Homes are the folders Claude Code and Codex read their configuration from. T3 holds the separate homes
// T3 Code's provider instances run with; they get the instructions only, since each keeps its own
// endpoint, login and settings.
type Homes struct {
	Claude, Codex string
	T3            t3code.AgentHomes
}

// HostHomes are this machine's real folders.
func HostHomes() Homes {
	homes := Homes{Claude: host.ClaudeHome(), Codex: host.CodexHome()}
	if t3, err := t3code.Home(); err == nil {
		homes.T3 = t3code.ProviderHomes(t3, host.Home())
	}
	return homes
}

// Sources are where the configuration comes from: spinup's data, then your library's instructions.
type Sources struct {
	Spinup source.Source
	Yours  library.Library
}

// File is a managed file and the content it should have.
type File struct {
	Path    string
	Content string
}

// Plan lists every managed file with the content it should have on this machine.
func Plan(from Sources, homes Homes) ([]File, error) {
	data := from.Spinup.Data()
	instructions, err := instructionsText(data, from.Yours.Files())
	if err != nil {
		return nil, err
	}
	files := instructionFiles(homes, instructions)
	subagents, err := subagentFiles(data, homes.Claude)
	if err != nil {
		return nil, err
	}
	files = append(files, subagents...)

	settings, err := settingsFile(data, homes.Claude)
	if err != nil {
		return nil, err
	}
	codex, err := codexFile(data, homes.Codex)
	if err != nil {
		return nil, err
	}
	return append(append(files, settings...), codex...), nil
}

func instructionFiles(homes Homes, instructions string) []File {
	paths := []string{filepath.Join(homes.Claude, "CLAUDE.md"), filepath.Join(homes.Codex, "AGENTS.md")}
	for _, dir := range homes.T3.Claude {
		paths = append(paths, filepath.Join(dir, "CLAUDE.md"))
	}
	for _, dir := range homes.T3.Codex {
		paths = append(paths, filepath.Join(dir, "AGENTS.md"))
	}
	var files []File
	seen := map[string]bool{}
	for _, path := range paths {
		key := filepath.Clean(path)
		if host.Windows {
			key = strings.ToLower(key)
		}
		if seen[key] {
			continue
		}
		seen[key] = true
		files = append(files, File{path, instructions})
	}
	return files
}

func instructionsText(data, yours fs.FS) (string, error) {
	text, err := fs.ReadFile(data, "agents/"+instructionsFile)
	if err != nil {
		return "", err
	}
	personal, err := fs.ReadFile(yours, library.Instructions)
	if errors.Is(err, fs.ErrNotExist) {
		return string(text), nil
	}
	if err != nil {
		return "", err
	}
	return strings.TrimRight(string(text), " \t\r\n") + "\n\n" + string(personal), nil
}

func subagentFiles(data fs.FS, claudeHome string) ([]File, error) {
	entries, err := fs.ReadDir(data, subagentsDir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var files []File
	for _, entry := range entries {
		if entry.IsDir() || path.Ext(entry.Name()) != ".md" {
			continue
		}
		text, err := fs.ReadFile(data, path.Join(subagentsDir, entry.Name()))
		if err != nil {
			return nil, err
		}
		files = append(files, File{filepath.Join(claudeHome, "agents", entry.Name()), string(text)})
	}
	return files, nil
}

func settingsFile(data fs.FS, claudeHome string) ([]File, error) {
	target := filepath.Join(claudeHome, "settings.json")
	current, _, err := readManaged(target)
	if err != nil {
		return nil, err
	}
	if current == "" {
		current = "{}"
	}
	patch, err := fs.ReadFile(data, claudeSettings)
	if err != nil {
		return nil, err
	}
	merged, changed, err := mergeSettings([]byte(current), patch)
	if err != nil || !changed {
		return nil, err
	}
	return []File{{target, merged}}, nil
}

func codexFile(data fs.FS, codexHome string) ([]File, error) {
	target := filepath.Join(codexHome, "config.toml")
	current, _, err := readManaged(target)
	if err != nil {
		return nil, err
	}
	wanted, err := fs.ReadFile(data, codexSettings)
	if err != nil {
		return nil, err
	}
	edited, err := applyCodexSettings(current, string(wanted))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", target, err)
	}
	if edited == current {
		return nil, nil
	}
	return []File{{target, edited}}, nil
}

func readManaged(target string) (text string, exists bool, err error) {
	raw, err := os.ReadFile(target)
	if errors.Is(err, fs.ErrNotExist) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	return strings.ReplaceAll(string(raw), "\r\n", "\n"), true, nil
}
