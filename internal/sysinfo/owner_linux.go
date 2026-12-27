package sysinfo

import (
	"fmt"
	"os"
	"os/user"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

var userNames sync.Map

func userName(uid uint32) string {
	if name, ok := userNames.Load(uid); ok {
		return name.(string)
	}
	name := strconv.Itoa(int(uid))
	if u, err := user.LookupId(name); err == nil {
		name = u.Username
	}
	userNames.Store(uid, name)
	return name
}

func ownerOf(pid int) string {
	var st syscall.Stat_t
	if syscall.Stat(fmt.Sprintf("/proc/%d", pid), &st) != nil {
		return ""
	}
	return userName(st.Uid)
}

// diskUse is what a program moved from and to disk; the kernel tells its owner only.
func diskUse(pid int) (read, written uint64) {
	data, err := os.ReadFile(fmt.Sprintf("/proc/%d/io", pid))
	if err != nil {
		return 0, 0
	}
	for _, line := range strings.Split(string(data), "\n") {
		key, value, _ := strings.Cut(line, ": ")
		switch key {
		case "read_bytes":
			read, _ = strconv.ParseUint(value, 10, 64)
		case "write_bytes":
			written, _ = strconv.ParseUint(value, 10, 64)
		}
	}
	return read, written
}
