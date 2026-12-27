//go:build !windows

package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"runtime"
	"strings"
)

func inDesktop(ctx context.Context, job desktopJob) (desktopReply, error) { return job.run(ctx) }

var errNoPrompt = errors.New("this machine can't show a question; answer in its dashboard")

// askYesNo shows the desktop's own prompt; it goes away with ctx, when the question is answered elsewhere.
func askYesNo(ctx context.Context, question string) (bool, error) {
	if runtime.GOOS == "darwin" {
		script := `on run argv
display dialog (item 1 of argv) with title "spillup" buttons {"Don't Allow", "Allow"} default button "Don't Allow" cancel button "Don't Allow" with icon caution
end run`
		out, err := exec.CommandContext(ctx, "/usr/bin/osascript", "-e", script, question).Output()
		if err != nil && ctx.Err() == nil && errors.As(err, new(*exec.ExitError)) {
			return false, nil
		}
		return strings.Contains(string(out), "returned:Allow"), err
	}
	cmd := exec.CommandContext(ctx, "notify-send", "--app-name=spillup", "--urgency=critical", "--wait",
		"--action=allow=Allow", "--action=deny=Don't Allow", "spillup", question)
	cmd.Env = os.Environ()
	if os.Getenv("DBUS_SESSION_BUS_ADDRESS") == "" {
		cmd.Env = append(cmd.Env, fmt.Sprintf("DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/%d/bus", os.Getuid()))
	}
	out, err := cmd.Output()
	if err != nil {
		return false, errNoPrompt
	}
	switch strings.TrimSpace(string(out)) {
	case "allow":
		return true, nil
	case "deny":
		return false, nil
	}
	return false, errNoPrompt
}

type desktopSessionCmd struct{}

func (desktopSessionCmd) Run() error {
	return errors.New("this helper is used by the Windows desktop")
}
