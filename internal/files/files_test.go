package files

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestNothingOutsideTheShareIsReachable(t *testing.T) {
	top := t.TempDir()
	s := Share{Dir: filepath.Join(top, "home")}
	write(t, filepath.Join(s.Dir, "ok.txt"), "ok")
	write(t, filepath.Join(top, "secret.txt"), "secret")
	if err := os.Symlink(top, filepath.Join(s.Dir, "out")); err == nil {
		if _, _, err := s.Open("out/secret.txt"); err == nil {
			t.Error("a link led out of the share")
		}
		if l, err := s.List("out"); err == nil {
			t.Errorf("listed outside the share: %+v", l)
		}
		if _, err := s.Save("out", "planted.txt", strings.NewReader("x")); err == nil {
			t.Error("saved through a link out of the share")
		}
	}
	for _, p := range []string{"../secret.txt", `..\secret.txt`, "a/../../secret.txt", "/../secret.txt"} {
		if f, _, err := s.Open(p); err == nil {
			data, _ := io.ReadAll(f)
			f.Close()
			t.Errorf("%q opened %q", p, data)
		}
	}
	if _, err := os.Stat(filepath.Join(top, "planted.txt")); err == nil {
		t.Error("a file was planted outside the share")
	}
}

func TestSaveNeverReplacesAFile(t *testing.T) {
	s := Share{Dir: t.TempDir()}
	for i, want := range []string{"a.txt", "a (2).txt", "a (3).txt"} {
		got, err := s.Save(Inbox, "a.txt", strings.NewReader(want))
		if err != nil || got != want {
			t.Fatalf("save %d = %q, %v; want %q", i, got, err, want)
		}
	}
	data, _ := os.ReadFile(filepath.Join(s.Dir, Inbox, "a.txt"))
	if string(data) != "a.txt" {
		t.Errorf("the first file now holds %q", data)
	}
}

type breaksOff struct{ sent bool }

func (b *breaksOff) Read(p []byte) (int, error) {
	if b.sent {
		return 0, errors.New("connection reset")
	}
	b.sent = true
	return copy(p, "half"), nil
}

func TestABrokenTransferLeavesNothing(t *testing.T) {
	s := Share{Dir: t.TempDir()}
	if _, err := s.Save("", "big.iso", &breaksOff{}); err == nil {
		t.Fatal("a broken transfer reported success")
	}
	if l, _ := s.List(""); len(l.Entries) != 0 {
		t.Errorf("left %+v behind", l.Entries)
	}
}

func TestSaveRefusesNamesThatAreNotPlainFileNames(t *testing.T) {
	s := Share{Dir: t.TempDir()}
	for _, name := range []string{"", ".", "..", ".bashrc", "../x", `..\x`, "a/b", "C:x", "x.txt:stream", "trailing.", "trailing ", "bad\nname"} {
		if got, err := s.Save("", name, strings.NewReader("x")); !errors.Is(err, ErrBadName) {
			t.Errorf("%q saved as %q, %v", name, got, err)
		}
	}
}

func TestListShowsFoldersFirstAndHidesDotFiles(t *testing.T) {
	s := Share{Dir: t.TempDir()}
	write(t, filepath.Join(s.Dir, "b.txt"), "12")
	write(t, filepath.Join(s.Dir, ".ssh", "id"), "x")
	write(t, filepath.Join(s.Dir, "Zed", "z"), "x")
	l, err := s.List("/")
	if err != nil || len(l.Entries) != 2 || !l.Entries[0].Folder || l.Entries[1].Size != 2 {
		t.Fatalf("listing = %+v, %v", l, err)
	}
	if l, err := s.List(Inbox); err != nil || len(l.Entries) != 0 {
		t.Errorf("a machine without a Downloads folder: %+v, %v", l, err)
	}
	for _, p := range []string{".ssh/id", "Zed/../.ssh/id", "appdata/x"} {
		if _, _, err := s.Open(p); !errors.Is(err, ErrPrivate) {
			t.Errorf("%q: %v, want it kept private", p, err)
		}
	}
	if _, err := s.List("missing"); err == nil {
		t.Error("a missing folder listed as empty")
	}
}
