package config

import (
	"strings"
	"testing"

	"github.com/darkyeg/spinup/internal/access"
)

func TestLoadRefusesAnUnsafeFailoverTime(t *testing.T) {
	t.Setenv("SPINUP_HOME", t.TempDir())
	for _, c := range []struct {
		seconds int
		ok      bool
	}{{180, true}, {150, true}, {149, false}, {30, false}} {
		cfg := Defaults()
		cfg.FailoverAfterSeconds = c.seconds
		if err := Save(cfg); err != nil {
			t.Fatal(err)
		}
		_, err := Load()
		if (err == nil) != c.ok {
			t.Errorf("failover %ds: err %v, want ok=%v", c.seconds, err, c.ok)
		}
		if err != nil && !strings.Contains(err.Error(), "at least 150") {
			t.Errorf("the error must say the minimum: %v", err)
		}
	}
}

func TestTurningTerminalsOffAlsoClosesFilesUntilTheyGetTheirOwnMode(t *testing.T) {
	c := Defaults()
	if p := c.AccessPolicy(); p[access.Files] != access.Trust || p[access.Terminal] != access.Trust {
		t.Fatalf("a fresh machine = %v, want everything trusted as before", p)
	}
	c.Terminals = false
	if p := c.AccessPolicy(); p[access.Files] != access.Off || p[access.Terminal] != access.Off {
		t.Errorf("terminals off = %v, want files off too", p)
	}
	p := c.AccessPolicy()
	p[access.Files] = access.Once
	c.SetAccessPolicy(p)
	if got := c.AccessPolicy(); c.Terminals || got[access.Files] != access.Once || got[access.Terminal] != access.Off {
		t.Errorf("after choosing a mode for files = %v (terminals %v)", got, c.Terminals)
	}
}
