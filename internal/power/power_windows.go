package power

import (
	"context"
	"errors"
	"time"

	"github.com/darkyeg/spinup/internal/shell"
	"golang.org/x/sys/windows"
)

var (
	setSuspendState = windows.NewLazySystemDLL("powrprof.dll").NewProc("SetSuspendState")
	lockWorkStation = windows.NewLazySystemDLL("user32.dll").NewProc("LockWorkStation")
)

func allowed(context.Context, Action) error { return nil }

func start(a Action) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	switch a {
	case Restart:
		return shell.Run(ctx, "shutdown.exe", "/r", "/t", "0")
	case ShutDown:
		return shell.Run(ctx, "shutdown.exe", "/s", "/t", "0")
	}
	if ok, _, err := setSuspendState.Call(0, 0, 0); ok == 0 {
		return err
	}
	return nil
}

// LockScreen locks the desktop this program runs in.
func LockScreen(context.Context, string) error {
	if ok, _, _ := lockWorkStation.Call(); ok == 0 {
		return errors.New("nobody is signed in to a desktop here")
	}
	return nil
}
