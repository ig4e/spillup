package t3code

import (
	"context"
	"errors"
	"fmt"
)

// Startup is how T3 Code comes up on a machine.
type Startup string

const (
	StartService Startup = "service" // its background service, from boot, with no window
	StartApp     Startup = "app"     // the desktop app, when you sign in
	StartOff     Startup = "off"     // only when you open it
)

// ErrNoApp means there is no desktop app here to open at sign-in.
var ErrNoApp = errors.New("T3 Code's desktop app isn't installed on this machine")

// HasApp reports whether the desktop app is installed, not only the `t3` command.
func HasApp() bool { return findApp() != "" }

// StartsWith reads how T3 Code comes up here now, from what is installed rather than from what was once chosen.
func (t T3) StartsWith(ctx context.Context) Startup {
	switch {
	case t.ServiceAtBoot(ctx):
		return StartService
	case appAtSignIn():
		return StartApp
	}
	return StartOff
}

// SetStartup changes it, leaving only the chosen one. Turning the service off stops the agents running in it.
func (t T3) SetStartup(ctx context.Context, to Startup) error {
	app := ""
	switch to {
	case StartService, StartOff:
	case StartApp:
		if app = findApp(); app == "" {
			return ErrNoApp
		}
	default:
		return fmt.Errorf("T3 Code can't start as %q", to)
	}
	if to == StartService {
		if err := t.Up(ctx); err != nil {
			return err
		}
	} else if t.ServiceAtBoot(ctx) {
		if _, err := t.run(ctx, "service", "uninstall"); err != nil {
			return err
		}
	}
	if to == StartApp {
		if _, err := t.EnableNetworkAccess(); err != nil {
			return err
		}
	}
	return setAppAtSignIn(app)
}
