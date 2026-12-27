package sysinfo

import (
	"unsafe"

	"golang.org/x/sys/windows"
)

const filetimePerSecond = 1e7

var (
	getProcessIoCounters = kernel32.NewProc("GetProcessIoCounters")
	getPerformanceInfo   = kernel32.NewProc("K32GetPerformanceInfo")
)

type owner struct {
	created uint64
	user    string
}

// ownerCache asks for each program's owner once: a program never changes hands, and asking is slow.
type ownerCache map[int]owner

var owners = ownerCache{}

func (c ownerCache) of(pid int, created uint64, h windows.Handle) string {
	if known, ok := c[pid]; ok && known.created == created {
		return known.user
	}
	c[pid] = owner{created, ownerOf(h)}
	return c[pid].user
}

func (c ownerCache) forget(running map[int]procTimes) {
	for pid := range c {
		if _, ok := running[pid]; !ok {
			delete(c, pid)
		}
	}
}

func diskUse(h windows.Handle) (read, written uint64) {
	var c windows.IO_COUNTERS
	if ok, _, _ := getProcessIoCounters.Call(uintptr(h), uintptr(unsafe.Pointer(&c))); ok == 0 {
		return 0, 0
	}
	return c.ReadTransferCount, c.WriteTransferCount
}

// performanceInfo is PERFORMANCE_INFORMATION; its sizes are in pages.
type performanceInfo struct {
	size                                               uint32
	commitTotal, commitLimit, commitPeak               uintptr
	physicalTotal, physicalAvailable, systemCache      uintptr
	kernelTotal, kernelPaged, kernelNonpaged, pageSize uintptr
	handles, processes, threads                        uint32
}

func systemCache() uint64 {
	p := performanceInfo{size: uint32(unsafe.Sizeof(performanceInfo{}))}
	if ok, _, _ := getPerformanceInfo.Call(uintptr(unsafe.Pointer(&p)), uintptr(p.size)); ok == 0 {
		return 0
	}
	return uint64(p.systemCache) * uint64(p.pageSize)
}
