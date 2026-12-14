package t3code

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

const (
	claudeDriver = "claudeAgent"
	codexDriver  = "codex"
)

// AgentHomes are the config folders T3 Code's Claude and Codex provider instances run with.
type AgentHomes struct{ Claude, Codex []string }

type providerSettings struct {
	ProviderInstances map[string]struct {
		Driver string `json:"driver"`
		Config struct {
			HomePath string `json:"homePath"`
		} `json:"config"`
	} `json:"providerInstances"`
}

// ProviderHomes lists the existing homes T3 Code's provider instances set in its settings.json; instances
// without their own home use the normal one, which spinup already configures.
func ProviderHomes(t3Home, userHome string) AgentHomes {
	data, err := os.ReadFile(filepath.Join(t3Home, "userdata", "settings.json"))
	if err != nil {
		return AgentHomes{}
	}
	var s providerSettings
	if json.Unmarshal(data, &s) != nil {
		return AgentHomes{}
	}
	var homes AgentHomes
	for _, instance := range s.ProviderInstances {
		dir := expandHome(instance.Config.HomePath, userHome)
		if dir == "" || !isDir(dir) {
			continue
		}
		switch instance.Driver {
		case claudeDriver:
			homes.Claude = appendNew(homes.Claude, dir)
		case codexDriver:
			homes.Codex = appendNew(homes.Codex, dir)
		}
	}
	slices.Sort(homes.Claude)
	slices.Sort(homes.Codex)
	return homes
}

func expandHome(path, userHome string) string {
	path = strings.TrimSpace(path)
	if path == "~" {
		return userHome
	}
	if rest, ok := strings.CutPrefix(path, "~/"); ok {
		return filepath.Join(userHome, rest)
	}
	if rest, ok := strings.CutPrefix(path, `~\`); ok {
		return filepath.Join(userHome, rest)
	}
	if path == "" {
		return ""
	}
	return filepath.Clean(path)
}

func isDir(path string) bool {
	fi, err := os.Stat(path)
	return err == nil && fi.IsDir()
}

func appendNew(dirs []string, dir string) []string {
	if slices.Contains(dirs, dir) {
		return dirs
	}
	return append(dirs, dir)
}
