package main

import (
	"testing"
	"time"
)

func TestTheDashboardHearsHowAnUpdateGoes(t *testing.T) {
	t.Setenv("SPINUP_HOME", t.TempDir())
	if r, ok := readUpdateRecord(); ok {
		t.Fatalf("made up %+v", r)
	}
	teller := tellUpdate()
	teller.at(2, 10, "Downloading spillup")
	teller.part(1, 1000)
	teller.part(500, 1000)
	r, _ := readUpdateRecord()
	if s := r.shown(time.Now()); !s.Running || s.Step != 2 || s.Part != 0.5 {
		t.Fatalf("shown %+v", s)
	}
	if s := r.shown(time.Now().Add(updateSilent + time.Second)); s.Running || !s.Done || len(s.Failed) != 1 {
		t.Fatalf("an update that died still runs: %+v", s)
	}
	teller.end([]string{"Remote desktop: in use"})
	r, _ = readUpdateRecord()
	if s := r.shown(time.Now()); s.Running || !s.Done || len(s.Failed) != 1 || s.Version != version {
		t.Fatalf("ended %+v", s)
	}
	if s := r.shown(time.Now().Add(updateRemembered + time.Minute)); s.Done {
		t.Fatal("still talks about an update of long ago")
	}
}
