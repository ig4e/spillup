// Package power puts this machine to sleep, restarts it, or turns it off.
package power

import (
	"context"
	"fmt"
	"time"
)

type Action string

const (
	Lock     Action = "lock"
	Sleep    Action = "sleep"
	Restart  Action = "restart"
	ShutDown Action = "shutdown"
)

// afterAnswer lets the dashboard hear that it worked before the machine is gone.
const afterAnswer = 1500 * time.Millisecond

// Check refuses what isn't an action.
func Check(a Action) error {
	switch a {
	case Lock, Sleep, Restart, ShutDown:
		return nil
	}
	return fmt.Errorf("unknown power action %q", a)
}

// Do starts the action. Lock is not here: only a program in the signed-in desktop can do it everywhere.
func Do(ctx context.Context, a Action) error {
	if a == Lock {
		return fmt.Errorf("locking belongs to the desktop")
	}
	if err := Check(a); err != nil {
		return err
	}
	if err := allowed(ctx, a); err != nil {
		return err
	}
	time.AfterFunc(afterAnswer, func() { _ = start(a) })
	return nil
}
