package t3code

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"testing"
)

func TestProviderHomesListsExistingClaudeAndCodexHomes(t *testing.T) {
	user := t.TempDir()
	t3 := filepath.Join(user, ".t3")
	proxyCodex := filepath.Join(t3, "providers", "proxy", "codex")
	proxyClaude := filepath.Join(t3, "providers", "proxy", "claude")
	tildeCodex := filepath.Join(user, ".codex_proxy")
	for _, dir := range []string{proxyCodex, proxyClaude, tildeCodex, filepath.Join(t3, "userdata")} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	instance := func(driver, home string) map[string]any {
		config := map[string]any{}
		if home != "" {
			config["homePath"] = home
		}
		return map[string]any{"driver": driver, "config": config}
	}
	settings, _ := json.Marshal(map[string]any{"providerInstances": map[string]any{
		"proxy":        instance("codex", proxyCodex),
		"proxy-claude": instance("claudeAgent", proxyClaude),
		"tilde":        instance("codex", "~/.codex_proxy"),
		"same":         instance("codex", proxyCodex),
		"gone":         instance("codex", filepath.Join(user, "missing")),
		"normal":       instance("claudeAgent", ""),
		"other":        instance("antigravity", proxyClaude),
	}})
	if err := os.WriteFile(filepath.Join(t3, "userdata", "settings.json"), settings, 0o644); err != nil {
		t.Fatal(err)
	}
	want := AgentHomes{Claude: []string{proxyClaude}, Codex: []string{proxyCodex, tildeCodex}}
	slices.Sort(want.Codex)
	if got := ProviderHomes(t3, user); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestProviderHomesWithoutSettingsIsEmpty(t *testing.T) {
	if got := ProviderHomes(t.TempDir(), t.TempDir()); len(got.Claude)+len(got.Codex) != 0 {
		t.Fatalf("got %+v", got)
	}
}
