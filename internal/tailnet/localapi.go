package tailnet

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"time"
)

// localWithin bounds one question to the daemon; what is left of statusWithin goes to the CLI.
const localWithin = 4 * time.Second

const localStatusLimit = 16 << 20

// dialLocal reaches Tailscale's daemon on this machine. Tests replace it.
var dialLocal = dialDaemon

var errNoLocalAPI = errors.New("Tailscale's local API isn't reachable here")

// localStatus asks the daemon what `tailscale status --json` would, without starting a process: on a machine
// too busy to start one in time, the daemon that is already running still answers.
func localStatus(ctx context.Context) (Status, error) {
	ctx, cancel := context.WithTimeout(ctx, localWithin)
	defer cancel()
	resp, err := askDaemon(ctx, "/localapi/v0/status")
	if err != nil {
		return Status{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return Status{}, fmt.Errorf("Tailscale's local API answered %s", resp.Status)
	}
	data, err := io.ReadAll(io.LimitReader(resp.Body, localStatusLimit))
	if err != nil {
		return Status{}, err
	}
	return parse(data)
}

func askDaemon(ctx context.Context, path string) (*http.Response, error) {
	transport := &http.Transport{
		DisableKeepAlives: true,
		DialContext:       func(ctx context.Context, _, _ string) (net.Conn, error) { return dialLocal(ctx) },
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, "http://local-tailscaled.sock"+path, nil)
	if err != nil {
		return nil, err
	}
	return (&http.Client{Transport: transport}).Do(req)
}
