package t3code

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// fakeT3 is a `t3` that keeps one link the way T3 does: it won't replace it until it is told to forget it.
const fakeT3 = `#!/bin/sh
echo "$*" >> "$T3CODE_HOME/calls"
case "$1 $2" in
"environment list")
  if [ -f "$T3CODE_HOME/old" ]; then echo '[{"environmentId":"env-1","url":"https://desk.old.example","access":"full-access","status":"reachable"}]'; else echo '[]'; fi ;;
"environment unlink") rm "$T3CODE_HOME/old" ;;
"environment link")
  if [ -f "$T3CODE_HOME/old" ]; then echo "Error: desk is already linked over an encrypted address. Forget that link first" >&2; exit 1; fi ;;
esac
`

func relinkHome(t *testing.T) T3 {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("the fake t3 is a shell script")
	}
	home := t.TempDir()
	bin := filepath.Join(home, "t3")
	if err := os.WriteFile(bin, []byte(fakeT3), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, "old"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	return T3{Bin: bin, Home: home}
}

func TestLinkReplacesAnOldLinkT3RefusesToMove(t *testing.T) {
	t3 := relinkHome(t)
	if err := os.WriteFile(filepath.Join(t3.Home, "t3"), []byte(strings.Replace(fakeT3, `"status":"reachable"`, `"status":"expired"`, 1)), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := t3.Link(t.Context(), "http://desk.tail.example:3773", "CODE", "env-1"); err != nil {
		t.Fatalf("an old link stopped a new one: %v", err)
	}
	calls, _ := os.ReadFile(filepath.Join(t3.Home, "calls"))
	if !strings.Contains(string(calls), "environment unlink env-1") || strings.Count(string(calls), "environment link ") != 2 {
		t.Errorf("t3 was asked:\n%s", calls)
	}
}

func TestLinkNeverForgetsALinkItCannotName(t *testing.T) {
	t3 := relinkHome(t)
	if err := t3.Link(t.Context(), "http://desk.tail.example:3773", "CODE", ""); err == nil {
		t.Fatal("T3 refused, but Link reported success")
	}
	if _, err := os.Stat(filepath.Join(t3.Home, "old")); err != nil {
		t.Error("forgot a link without knowing it was the same machine")
	}
}
