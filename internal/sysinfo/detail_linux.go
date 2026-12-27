package sysinfo

import (
	"fmt"
	"os"
	"os/user"
	"strconv"
	"strings"
	"syscall"
	"time"
)

// ticksPerSecond is USER_HZ, which Linux fixes at 100 for what it tells programs.
const ticksPerSecond = 100

// Describe reads one program from /proc. What its owner keeps from us stays empty.
func Describe(pid int) (Detail, error) {
	dir := fmt.Sprintf("/proc/%d", pid)
	info, err := os.Stat(dir)
	if err != nil {
		return Detail{}, err
	}
	name, f, ok := statOf(dir)
	if !ok {
		return Detail{}, os.ErrNotExist
	}
	d := Detail{PID: pid, Name: name}
	d.Parent, _ = strconv.Atoi(f[1])
	d.Threads, _ = strconv.Atoi(f[17])
	d.ParentName, _, _ = statOf(fmt.Sprintf("/proc/%d", d.Parent))
	if ticks, err := strconv.ParseInt(f[19], 10, 64); err == nil {
		d.Started = bootTime().Add(time.Duration(ticks) * time.Second / ticksPerSecond)
	}
	if st, ok := info.Sys().(*syscall.Stat_t); ok {
		d.User = strconv.Itoa(int(st.Uid))
		if u, err := user.LookupId(d.User); err == nil {
			d.User = u.Username
		}
	}
	if line, err := os.ReadFile(dir + "/cmdline"); err == nil {
		d.Command = strings.TrimSpace(strings.ReplaceAll(string(line), "\x00", " "))
	}
	d.Path, _ = os.Readlink(dir + "/exe")
	return d, nil
}

// statOf splits /proc/<pid>/stat into the program's name and the numbers after it.
func statOf(dir string) (name string, fields []string, ok bool) {
	data, err := os.ReadFile(dir + "/stat")
	if err != nil {
		return "", nil, false
	}
	text := string(data)
	open, end := strings.IndexByte(text, '('), strings.LastIndexByte(text, ')')
	if open < 0 || end < open {
		return "", nil, false
	}
	fields = strings.Fields(text[end+1:])
	return text[open+1 : end], fields, len(fields) >= 22
}

func bootTime() time.Time {
	data, _ := os.ReadFile("/proc/stat")
	_, after, _ := strings.Cut(string(data), "\nbtime ")
	line, _, _ := strings.Cut(after, "\n")
	secs, _ := strconv.ParseInt(line, 10, 64)
	return time.Unix(secs, 0)
}
