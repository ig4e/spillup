package main

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/darkyeg/spinup/internal/config"
)

func TestMachinesAreRememberedAndWrittenOnlyWhenTheyChange(t *testing.T) {
	path := filepath.Join(t.TempDir(), "known.json")
	m := &machineMemory{path: func() string { return path }}
	desk := knownMachine{Hold: config.HoldHub, Cards: []string{"aa:bb:cc:00:11:22"}}
	m.keep(map[string]knownMachine{"desk": desk})
	m.keep(map[string]knownMachine{"nas": {}})
	if all := m.all(); len(all) != 2 || !all["desk"].equal(desk) {
		t.Fatalf("kept %+v", all)
	}
	before, _ := os.Stat(path)
	if err := os.Chmod(filepath.Dir(path), 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(filepath.Dir(path), 0o700)
	m.keep(map[string]knownMachine{"desk": desk})
	if after, _ := os.Stat(path); !os.SameFile(before, after) {
		t.Error("wrote the same thing again")
	}
}
