package sysinfo

import (
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sys/windows"
)

// Describe reads one program. What it keeps from us, as the system's own do, stays empty.
func Describe(pid int) (Detail, error) {
	d := Detail{PID: pid}
	eachProcess(func(e *windows.ProcessEntry32) {
		if int(e.ProcessID) == pid {
			d.Name, d.Parent, d.Threads = windows.UTF16ToString(e.ExeFile[:]), int(e.ParentProcessID), int(e.Threads)
		}
	})
	if d.Name == "" {
		return Detail{}, os.ErrNotExist
	}
	eachProcess(func(e *windows.ProcessEntry32) {
		if int(e.ProcessID) == d.Parent {
			d.ParentName = windows.UTF16ToString(e.ExeFile[:])
		}
	})
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		return d, nil
	}
	defer windows.CloseHandle(h)
	var created, exited, kernel, user windows.Filetime
	if windows.GetProcessTimes(h, &created, &exited, &kernel, &user) == nil {
		d.Started = time.Unix(0, created.Nanoseconds())
	}
	path := make([]uint16, windows.MAX_LONG_PATH)
	size := uint32(len(path))
	if windows.QueryFullProcessImageName(h, 0, &path[0], &size) == nil {
		d.Path = filepath.Clean(windows.UTF16ToString(path[:size]))
	}
	d.User = ownerOf(h)
	return d, nil
}

func ownerOf(process windows.Handle) string {
	var token windows.Token
	if windows.OpenProcessToken(process, windows.TOKEN_QUERY, &token) != nil {
		return ""
	}
	defer token.Close()
	user, err := token.GetTokenUser()
	if err != nil {
		return ""
	}
	name, _, _, _ := user.User.Sid.LookupAccount("")
	return name
}
