package main

import (
	"context"
	"os/user"

	"github.com/darkyeg/spinup/internal/power"
)

// Power does what the dashboard's menu asks of this machine.
func (cliBackend) Power(ctx context.Context, a power.Action) error {
	if a != power.Lock {
		return power.Do(ctx, a)
	}
	_, err := inDesktop(ctx, desktopJob{Lock: true})
	return err
}

func lockDesktop(ctx context.Context) error {
	me, err := user.Current()
	if err != nil {
		return err
	}
	return power.LockScreen(ctx, me.Username)
}
