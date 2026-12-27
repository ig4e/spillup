//go:build !linux && !windows

package power

import (
	"context"
	"time"

	"github.com/darkyeg/spinup/internal/shell"
)

func allowed(context.Context, Action) error { return nil }

func start(a Action) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	switch a {
	case Restart:
		return shell.Run(ctx, "osascript", "-e", `tell application "System Events" to restart`)
	case ShutDown:
		return shell.Run(ctx, "osascript", "-e", `tell application "System Events" to shut down`)
	}
	return shell.Run(ctx, "pmset", "sleepnow")
}

// LockScreen turns the display off, which locks a Mac set to ask for its password then.
func LockScreen(ctx context.Context, _ string) error {
	return shell.Run(ctx, "pmset", "displaysleepnow")
}
