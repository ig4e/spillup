package atomicfile

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestReplaceProgramWhileOldOnesRun(t *testing.T) {
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	image, err := os.ReadFile(self)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "program.exe")
	put := func(name string) {
		t.Helper()
		if err := os.WriteFile(name, image, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	put(path)
	// Two generations are in use at once, as when an agent's helper outlives an update.
	for range 3 {
		cmd := exec.Command(path, "-test.run=TestStaysForAWhile")
		cmd.Env = append(os.Environ(), "STAY=1")
		if err := cmd.Start(); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = cmd.Process.Kill(); _ = cmd.Wait() })
		time.Sleep(100 * time.Millisecond)
		put(path + ".new")
		if err := ReplaceProgram(path+".new", path); err != nil {
			t.Fatalf("on %s: %v", runtime.GOOS, err)
		}
	}
	for _, p := range []string{path, path + ".old"} {
		if _, err := os.Stat(p); err != nil {
			t.Error(err)
		}
	}
}

func TestStaysForAWhile(t *testing.T) {
	if os.Getenv("STAY") == "" {
		t.Skip("only a helper of the test above")
	}
	time.Sleep(time.Minute)
}
