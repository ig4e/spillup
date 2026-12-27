package mcp

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/darkyeg/spinup/internal/jsonedit"
)

func clientHome(t *testing.T) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	t.Setenv("XDG_CONFIG_HOME", "")
}

func TestEveryClientGetsAndLosesAServer(t *testing.T) {
	servers := []Definition{
		{Name: "notes", Transport: "stdio", Command: "notes-server", Args: []string{"--stdio"}},
		{Name: "docs", Transport: "http", URL: "https://docs.example.test/mcp"},
	}
	for _, c := range clients {
		t.Run(c.name, func(t *testing.T) {
			clientHome(t)
			path := c.path()
			if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
				t.Fatal(err)
			}
			mine := "{\n  // My own settings\n  \"" + c.section + "\": {\"own\": {\"command\": \"mine\"}}\n}\n"
			if err := os.WriteFile(path, []byte(mine), 0o600); err != nil {
				t.Fatal(err)
			}
			m := testManager(t)
			for _, d := range servers {
				if err := m.Save(t.Context(), d, "local"); err != nil {
					t.Fatal(err)
				}
				if err := m.Target(t.Context(), d.Name, c.name, d.Revision(), true); err != nil {
					t.Fatal(err)
				}
			}
			text, _ := os.ReadFile(path)
			for _, want := range []string{"// My own settings", `"own"`, `"spillup-notes"`, `"run"`, "https://docs.example.test/mcp"} {
				if !strings.Contains(string(text), want) {
					t.Errorf("%s isn't in\n%s", want, text)
				}
			}
			for _, d := range servers {
				if err := m.Target(t.Context(), d.Name, c.name, "", false); err != nil {
					t.Fatal(err)
				}
				if entry, err := jsonedit.Get(mustRead(t, path), c.section, "spillup-"+d.Name); err != nil || entry != nil {
					t.Errorf("%s stayed: %s %v", d.Name, entry, err)
				}
			}
			if own, _ := jsonedit.Get(mustRead(t, path), c.section, "own"); own == nil {
				t.Error("the user's own server is gone")
			}
		})
	}
}

func TestAnEditedClientEntryIsLeftAlone(t *testing.T) {
	clientHome(t)
	c, _ := clientOf("cursor")
	if err := os.MkdirAll(filepath.Dir(c.path()), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(c.path(), []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	m, d := testManager(t), Definition{Name: "notes", Transport: "stdio", Command: "notes-server"}
	if err := m.Save(t.Context(), d, "local"); err != nil {
		t.Fatal(err)
	}
	if err := m.Target(t.Context(), d.Name, c.name, d.Revision(), true); err != nil {
		t.Fatal(err)
	}
	edited, err := jsonedit.Set(mustRead(t, c.path()), c.section, "spillup-notes", map[string]any{"command": "changed-by-hand"})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(c.path(), edited, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := m.Target(t.Context(), d.Name, c.name, "", false); err == nil || !strings.Contains(string(mustRead(t, c.path())), "changed-by-hand") {
		t.Fatalf("a hand edit was undone: %v", err)
	}
}

func TestAClientNobodyInstalledIsNotOffered(t *testing.T) {
	clientHome(t)
	t.Setenv("PATH", t.TempDir())
	for _, c := range clients {
		if c.installed() {
			t.Errorf("%s isn't here", c.name)
		}
	}
}

func mustRead(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return data
}
