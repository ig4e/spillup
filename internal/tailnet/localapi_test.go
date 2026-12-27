package tailnet

import (
	"context"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func withLocalAPI(t *testing.T, dial func(context.Context) (net.Conn, error)) {
	t.Helper()
	before := dialLocal
	dialLocal = dial
	t.Cleanup(func() { dialLocal = before })
}

func daemonAnswering(t *testing.T, h http.HandlerFunc) func(context.Context) (net.Conn, error) {
	t.Helper()
	srv := httptest.NewServer(h)
	t.Cleanup(srv.Close)
	return func(ctx context.Context) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "tcp", srv.Listener.Addr().String())
	}
}

func TestTheDaemonAnswersWithoutRunningTheCLI(t *testing.T) {
	cli, calls := fakeTailscale(t, "fail-always")
	withLocalAPI(t, daemonAnswering(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/localapi/v0/status" || r.Host != "local-tailscaled.sock" {
			t.Errorf("asked %s%s", r.Host, r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"BackendState":"Running","Self":{"DNSName":"desk.tail1234.ts.net.","TailscaleIPs":["100.64.0.2"],"Online":true}}`))
	}))
	st, err := cli.Status(context.Background())
	if err != nil || st.Self.Name != "desk" || !st.Self.Online {
		t.Fatalf("status = %+v, err = %v", st, err)
	}
	if calls() != 0 {
		t.Errorf("ran the CLI %d times, want 0 while the daemon answers", calls())
	}
}

func TestTheCLIAnswersWhenTheDaemonRefuses(t *testing.T) {
	cli, calls := fakeTailscale(t, "ok")
	withLocalAPI(t, daemonAnswering(t, func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "access denied", http.StatusForbidden)
	}))
	st, err := cli.Status(context.Background())
	if err != nil || st.Self.Name != "office-pc" || calls() != 1 {
		t.Errorf("status = %+v, err = %v after %d CLI runs, want the CLI's answer", st, err, calls())
	}
}

func TestADaemonThatHangsLeavesTimeForTheCLI(t *testing.T) {
	if testing.Short() {
		t.Skip("waits out localWithin")
	}
	t.Parallel()
	if localWithin > statusWithin/2 {
		t.Errorf("the daemon may use %s of %s, leaving the CLI less than half", localWithin, statusWithin)
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Second)
	defer cancel()
	silent, stop := net.Pipe()
	defer stop.Close()
	go func() { _, _ = stop.Read(make([]byte, 4096)) }()
	transport := &http.Transport{DialContext: func(context.Context, string, string) (net.Conn, error) { return silent, nil }}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, "http://local-tailscaled.sock/", nil)
	if _, err := transport.RoundTrip(req); err == nil {
		t.Error("a silent daemon must not count as an answer")
	}
}
