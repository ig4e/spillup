//go:build !windows && !darwin

package t3code

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const fakeServiceT3 = `#!/bin/sh
echo "$*" >> "$T3CODE_HOME/calls"
case "$1 $2" in
"status --json") if [ -f "$T3CODE_HOME/service" ]; then echo '{"service":{"installed":true}}'; else echo '{"service":{"installed":false}}'; fi ;;
"service uninstall") rm "$T3CODE_HOME/service" ;;
"up --lan") touch "$T3CODE_HOME/service" ;;
esac
`

func TestOnlyTheChosenStartupIsLeft(t *testing.T) {
	home := t.TempDir()
	t.Setenv("XDG_DATA_HOME", filepath.Join(home, "data"))
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, "config"))
	t3 := T3{Bin: filepath.Join(home, "t3"), Home: home}
	if err := os.WriteFile(t3.Bin, []byte(fakeServiceT3), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := t3.SetStartup(t.Context(), StartService); err != nil || t3.StartsWith(t.Context()) != StartService {
		t.Fatalf("service: %v, now %s", err, t3.StartsWith(t.Context()))
	}
	if findApp() == "" {
		if err := t3.SetStartup(t.Context(), StartApp); !errors.Is(err, ErrNoApp) || t3.StartsWith(t.Context()) != StartService {
			t.Fatalf("without the app: %v, and the service must stay", err)
		}
	}
	entry := filepath.Join(home, "data", "applications", "t3.desktop")
	if err := os.MkdirAll(filepath.Dir(entry), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(entry, []byte("[Desktop Entry]\nMimeType="+linkHandler+";\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, to := range []Startup{StartApp, StartService, StartApp, StartOff, StartOff} {
		if err := t3.SetStartup(t.Context(), to); err != nil {
			t.Fatalf("%s: %v", to, err)
		}
		if got := t3.StartsWith(t.Context()); got != to {
			t.Errorf("chose %s, but it starts with %s", to, got)
		}
		if to != StartApp && appAtSignIn() {
			t.Errorf("the app still opens at sign-in after choosing %s", to)
		}
	}
	if err := t3.SetStartup(t.Context(), "sometimes"); err == nil {
		t.Error("took a startup T3 doesn't have")
	}
	calls, _ := os.ReadFile(filepath.Join(home, "calls"))
	if strings.Count(string(calls), "service uninstall") != 2 {
		t.Errorf("t3 was asked:\n%s", calls)
	}
}
