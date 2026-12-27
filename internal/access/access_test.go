package access

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestDecide(t *testing.T) {
	for _, c := range []struct {
		name  string
		mode  Mode
		local bool
		known known
		want  Verdict
	}{
		{"trust lets every device in", Trust, false, known{}, Allow},
		{"off refuses even a remembered device", Off, true, known{remembered: true, visiting: true}, Deny},
		{"local lets in a device on this network", Local, true, known{}, Allow},
		{"local asks for one elsewhere", Local, false, known{}, Ask},
		{"local ignores what was remembered elsewhere", Local, false, known{remembered: true}, Ask},
		{"local honours an approved visit", Local, false, known{visiting: true}, Allow},
		{"once asks a new device", Once, true, known{}, Ask},
		{"once keeps a remembered device", Once, false, known{remembered: true}, Allow},
		{"always asks a remembered device", Always, true, known{remembered: true}, Ask},
		{"always honours an approved visit", Always, false, known{visiting: true}, Allow},
		{"an unknown mode asks", Mode("typo"), true, known{remembered: true}, Ask},
	} {
		if got := decide(c.mode, c.local, c.known); got != c.want {
			t.Errorf("%s: got %v, want %v", c.name, got, c.want)
		}
	}
}

func gateAt(t *testing.T) *Gate { return NewGate(filepath.Join(t.TempDir(), "access.json")) }

func mode(m Mode) func(Capability) Mode { return func(Capability) Mode { return m } }

func TestAnApprovedDeviceIsRememberedAcrossRestartsUntilForgotten(t *testing.T) {
	g, now := gateAt(t), time.Now()
	asked := 0
	g.OnAsk = func(Request) { asked++ }
	_, req, _ := g.Check(now, Once, "Phone", false, Terminal)
	if _, again, _ := g.Check(now, Once, "phone", false, Terminal); again.ID != req.ID || asked != 1 {
		t.Fatalf("a retry opened another question (%d asked)", asked)
	}
	if _, err := g.Answer(now, req.ID, true, mode(Once)); err != nil {
		t.Fatal(err)
	}
	restarted := NewGate(g.path)
	if v, _, _ := restarted.Check(now, Once, "phone", false, Terminal); v != Allow {
		t.Error("a remembered device was asked again after a restart")
	}
	if v, _, _ := restarted.Check(now, Once, "phone", false, Files); v != Ask {
		t.Error("allowing terminals also allowed files")
	}
	if err := restarted.Forget("PHONE"); err != nil {
		t.Fatal(err)
	}
	if v, _, _ := restarted.Check(now, Once, "phone", false, Terminal); v != Ask {
		t.Error("a forgotten device was let in")
	}
}

func TestAVisitEndsAfterItGoesQuiet(t *testing.T) {
	g, now := gateAt(t), time.Now()
	_, req, _ := g.Check(now, Always, "phone", false, Files)
	if _, err := g.Answer(now, req.ID, true, mode(Always)); err != nil {
		t.Fatal(err)
	}
	now = now.Add(visitLasts - time.Minute)
	if v, _, _ := g.Check(now, Always, "phone", false, Files); v != Allow {
		t.Fatal("the visit ended while in use")
	}
	now = now.Add(visitLasts - time.Minute)
	if v, _, _ := g.Check(now, Always, "phone", false, Files); v != Allow {
		t.Fatal("using the visit didn't extend it")
	}
	if v, _, _ := g.Check(now.Add(visitLasts+time.Second), Always, "phone", false, Files); v != Ask {
		t.Error("a quiet visit never ended")
	}
	if len(g.Remembered()) != 0 {
		t.Error("asking every time remembered the device")
	}
}

func TestARefusedDeviceWaitsBeforeItCanAskAgain(t *testing.T) {
	g, now := gateAt(t), time.Now()
	_, req, _ := g.Check(now, Always, "phone", false, Terminal)
	if _, err := g.Answer(now, req.ID, false, mode(Always)); err != nil {
		t.Fatal(err)
	}
	if v, _, _ := g.Check(now, Always, "phone", false, Terminal); v != Deny {
		t.Error("a refused device asked again at once")
	}
	if v, _, _ := g.Check(now.Add(refusalLasts+time.Second), Always, "phone", false, Terminal); v != Ask {
		t.Error("a refusal lasted forever")
	}
	if _, err := g.Answer(now, req.ID, true, mode(Always)); !errors.Is(err, ErrGone) {
		t.Errorf("an answered question was answered again: %v", err)
	}
}

func TestAnAbandonedQuestionCloses(t *testing.T) {
	g, now := gateAt(t), time.Now()
	_, req, _ := g.Check(now, Always, "phone", false, Terminal)
	later := now.Add(askingLasts + time.Second)
	if len(g.Waiting(later)) != 0 {
		t.Error("a question nobody waits for stayed open")
	}
	if _, err := g.Answer(later, req.ID, true, mode(Always)); !errors.Is(err, ErrGone) {
		t.Error("approved a question the device had given up on")
	}
}

func TestADamagedFileLetsNobodyIn(t *testing.T) {
	g := gateAt(t)
	if err := os.WriteFile(g.path, []byte(`{"remembered":[{"device":"phone"`), 0o600); err != nil {
		t.Fatal(err)
	}
	if v, _, _ := g.Check(time.Now(), Once, "phone", false, Terminal); v != Ask {
		t.Error("a damaged file let a device in")
	}
}
