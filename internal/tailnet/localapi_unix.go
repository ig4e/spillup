//go:build !windows

package tailnet

import (
	"context"
	"net"
	"os"
)

// daemonSockets are where tailscaled listens on Linux and FreeBSD, and on a Mac without the App Store app.
var daemonSockets = []string{"/var/run/tailscale/tailscaled.sock", "/var/run/tailscaled.socket"}

func dialDaemon(ctx context.Context) (net.Conn, error) {
	for _, path := range daemonSockets {
		if _, err := os.Stat(path); err == nil {
			return (&net.Dialer{}).DialContext(ctx, "unix", path)
		}
	}
	return nil, errNoLocalAPI
}
