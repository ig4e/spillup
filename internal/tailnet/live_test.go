package tailnet

import (
	"context"
	"os"
	"testing"
	"time"
)

// TestTheRealDaemonAnswers runs only where SPINUP_LIVE_TAILSCALE is set: on a machine with Tailscale up.
func TestTheRealDaemonAnswers(t *testing.T) {
	if os.Getenv("SPINUP_LIVE_TAILSCALE") == "" {
		t.Skip("needs Tailscale running; set SPINUP_LIVE_TAILSCALE=1")
	}
	start := time.Now()
	st, err := localStatus(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !st.Running || st.Self.IP == "" || !st.Self.Online {
		t.Errorf("status = running %v, self online %v", st.Running, st.Self.Online)
	}
	t.Logf("%d peers in %s", len(st.Peers), time.Since(start).Round(time.Millisecond))
}
