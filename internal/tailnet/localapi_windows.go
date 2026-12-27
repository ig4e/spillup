package tailnet

import (
	"context"
	"errors"
	"net"
	"os"
	"time"

	"golang.org/x/sys/windows"
)

// daemonPipe is tailscaled's pipe; only administrators can create one under this prefix, so nothing else can pose as it.
const daemonPipe = `\\.\pipe\ProtectedPrefix\Administrators\Tailscale\tailscaled`

const pipeBusyRetry = 20 * time.Millisecond

// dialDaemon lets the daemon identify this user, which it checks, but not act as them.
func dialDaemon(ctx context.Context) (net.Conn, error) {
	path, err := windows.UTF16PtrFromString(daemonPipe)
	if err != nil {
		return nil, err
	}
	for {
		h, err := windows.CreateFile(path, windows.GENERIC_READ|windows.GENERIC_WRITE, 0, nil, windows.OPEN_EXISTING,
			windows.FILE_FLAG_OVERLAPPED|windows.SECURITY_SQOS_PRESENT|windows.SECURITY_IDENTIFICATION, 0)
		switch {
		case err == nil:
			return pipeConn{os.NewFile(uintptr(h), daemonPipe)}, nil
		case errors.Is(err, windows.ERROR_FILE_NOT_FOUND):
			return nil, errNoLocalAPI
		case !errors.Is(err, windows.ERROR_PIPE_BUSY):
			return nil, err
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(pipeBusyRetry):
		}
	}
}

type pipeConn struct{ *os.File }

type pipeAddr struct{}

func (pipeAddr) Network() string { return "pipe" }
func (pipeAddr) String() string  { return daemonPipe }

func (pipeConn) LocalAddr() net.Addr  { return pipeAddr{} }
func (pipeConn) RemoteAddr() net.Addr { return pipeAddr{} }
