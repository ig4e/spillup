package tooluse

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// TestRealTranscripts measures a first look at this machine's own transcripts, where SPINUP_LIVE_USAGE names a home.
func TestRealTranscripts(t *testing.T) {
	home := os.Getenv("SPINUP_LIVE_USAGE")
	if home == "" {
		t.Skip("set SPINUP_LIVE_USAGE to a Claude config folder")
	}
	c := &Counter{Path: filepath.Join(t.TempDir(), "tools.gob"), Homes: func() Homes { return Homes{Claude: []string{home}} }}
	c.k = empty()
	start := time.Now()
	c.look(t.Context())
	fi, _ := os.Stat(c.Path)
	t.Logf("first look %s, %d days, %d seen, kept file %d KB", time.Since(start).Round(time.Millisecond), len(c.k.Days), len(c.k.Seen), fi.Size()>>10)
	start = time.Now()
	c.look(t.Context())
	t.Logf("second look %s", time.Since(start).Round(time.Millisecond))
}
