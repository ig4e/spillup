//go:build !linux && !windows

package sysinfo

import (
	"context"
	"errors"
	"os/exec"
	"strconv"
	"strings"
	"time"
)

func readBattery() *Battery { return nil }
func readVolumes() []Volume { return nil }

// Describe asks ps about one program.
func Describe(pid int) (Detail, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, "ps", "-o", "ppid=,user=,comm=", "-p", strconv.Itoa(pid)).Output()
	f := strings.Fields(string(out))
	if err != nil || len(f) < 3 {
		return Detail{}, errors.New("no such process")
	}
	parent, _ := strconv.Atoi(f[0])
	path := strings.Join(f[2:], " ")
	return Detail{PID: pid, Parent: parent, User: f[1], Path: path, Name: path[strings.LastIndexByte(path, '/')+1:]}, nil
}
