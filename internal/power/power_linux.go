package power

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/shell"
)

var verbs = map[Action]struct{ unit, question string }{
	Sleep:    {"suspend", "CanSuspend"},
	Restart:  {"reboot", "CanReboot"},
	ShutDown: {"poweroff", "CanPowerOff"},
}

// allowed asks logind first, so a machine that would want a password says so instead of doing nothing.
func allowed(ctx context.Context, a Action) error {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	out, err := shell.Output(ctx, "busctl", "call", "org.freedesktop.login1", "/org/freedesktop/login1", "org.freedesktop.login1.Manager", verbs[a].question)
	if err != nil {
		return nil // Without logind, the command itself decides.
	}
	return verdict(out)
}

func verdict(answer string) error {
	switch {
	case strings.Contains(answer, "yes"):
		return nil
	case strings.Contains(answer, "challenge"):
		return errors.New("this machine asks for an administrator's password before it does that")
	}
	return errors.New("this machine can't do that")
}

func start(a Action) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return shell.Run(ctx, "systemctl", verbs[a].unit)
}

// LockScreen locks the user's desktop session.
func LockScreen(ctx context.Context, user string) error {
	id, err := shell.Output(ctx, "loginctl", "show-user", user, "--property=Display", "--value")
	if err != nil || strings.TrimSpace(id) == "" {
		return errors.New("nobody is signed in to a desktop here")
	}
	return shell.Run(ctx, "loginctl", "lock-session", strings.TrimSpace(id))
}
