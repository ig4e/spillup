package sysinfo

import (
	"fmt"
	"runtime"
	"sync"
	"unsafe"

	"golang.org/x/sys/windows"
)

var getSystemPowerStatus = kernel32.NewProc("GetSystemPowerStatus")

// processorTimes is SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION; kernel time includes idle.
type processorTimes struct {
	idle, kernel, user, dpc, interrupt int64
	interrupts                         uint32
	_                                  uint32
}

const processorPerformance = 8

func coreReadings() []coreTimes {
	times := make([]processorTimes, runtime.NumCPU())
	size := uint32(unsafe.Sizeof(times[0])) * uint32(len(times))
	var got uint32
	if windows.NtQuerySystemInformation(processorPerformance, unsafe.Pointer(&times[0]), size, &got) != nil {
		return nil
	}
	out := make([]coreTimes, int(got)/int(unsafe.Sizeof(times[0])))
	for i := range out {
		total := uint64(times[i].kernel + times[i].user)
		out[i] = coreTimes{busy: total - uint64(times[i].idle), total: total}
	}
	return out
}

// diskPerformance is DISK_PERFORMANCE, whose first two numbers are bytes read and written since the disk came up.
type diskPerformance struct {
	read, written int64
	_             [72]byte
}

const (
	ioctlDiskPerformance = 0x70020
	mostDisks            = 8
)

// disks stay open: opening one with no access asked reads nothing and wakes nothing.
var disks = sync.OnceValue(func() (out []windows.Handle) {
	for i := range mostDisks {
		path, _ := windows.UTF16PtrFromString(fmt.Sprintf(`\\.\PhysicalDrive%d`, i))
		if h, err := windows.CreateFile(path, 0, windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE, nil, windows.OPEN_EXISTING, 0, 0); err == nil {
			out = append(out, h)
		}
	}
	return out
})

func diskBytes() (read, written uint64) {
	for _, h := range disks() {
		var p diskPerformance
		var got uint32
		if windows.DeviceIoControl(h, ioctlDiskPerformance, nil, 0, (*byte)(unsafe.Pointer(&p)), uint32(unsafe.Sizeof(p)), &got, nil) == nil {
			read, written = read+uint64(p.read), written+uint64(p.written)
		}
	}
	return read, written
}

type powerStatus struct {
	line, flag, percent, saver byte
	left, full                 uint32
}

const (
	noBattery      = 128
	unknownPercent = 255
	charging       = 8
)

func readBattery() *Battery {
	var p powerStatus
	if ok, _, _ := getSystemPowerStatus.Call(uintptr(unsafe.Pointer(&p))); ok == 0 || p.flag&noBattery != 0 || p.percent == unknownPercent {
		return nil
	}
	return &Battery{Percent: float64(p.percent), Charging: p.flag&charging != 0}
}

func readVolumes() (out []Volume) {
	letters, err := windows.GetLogicalDrives()
	if err != nil {
		return nil
	}
	for i := range 26 {
		if letters&(1<<i) == 0 {
			continue
		}
		name := string(rune('A'+i)) + ":"
		root, _ := windows.UTF16PtrFromString(name + `\`)
		var free, total, totalFree uint64
		if windows.GetDriveType(root) != windows.DRIVE_FIXED || windows.GetDiskFreeSpaceEx(root, &free, &total, &totalFree) != nil {
			continue
		}
		out = append(out, Volume{Name: name, Used: total - totalFree, Total: total})
	}
	return out
}
