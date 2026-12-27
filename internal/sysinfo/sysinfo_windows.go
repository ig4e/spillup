package sysinfo

import (
	"os"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

var (
	kernel32             = windows.NewLazySystemDLL("kernel32.dll")
	getSystemTimes       = kernel32.NewProc("GetSystemTimes")
	globalMemoryStatusEx = kernel32.NewProc("GlobalMemoryStatusEx")
	getTickCount64       = kernel32.NewProc("GetTickCount64")
	getProcessMemoryInfo = kernel32.NewProc("K32GetProcessMemoryInfo")
)

type processMemoryCounters struct {
	cb                         uint32
	pageFaultCount             uint32
	peakWorkingSetSize         uintptr
	workingSetSize             uintptr
	quotaPeakPagedPoolUsage    uintptr
	quotaPagedPoolUsage        uintptr
	quotaPeakNonPagedPoolUsage uintptr
	quotaNonPagedPoolUsage     uintptr
	pagefileUsage              uintptr
	peakPagefileUsage          uintptr
}

type memoryStatusEx struct {
	length, memoryLoad                 uint32
	totalPhys, availPhys               uint64
	totalPageFile, availPageFile       uint64
	totalVirtual, availVirtual, extVir uint64
}

func readSpecs() Specs {
	s := baseSpecs()
	if k, err := registry.OpenKey(registry.LOCAL_MACHINE, `HARDWARE\DESCRIPTION\System\CentralProcessor\0`, registry.QUERY_VALUE); err == nil {
		s.CPUModel, _, _ = k.GetStringValue("ProcessorNameString")
		k.Close()
	}
	return s
}

func filetime(ft windows.Filetime) uint64 {
	return uint64(ft.HighDateTime)<<32 | uint64(ft.LowDateTime)
}

func read() reading {
	var r reading
	var idle, kernel, user windows.Filetime
	if ok, _, _ := getSystemTimes.Call(uintptr(unsafe.Pointer(&idle)), uintptr(unsafe.Pointer(&kernel)), uintptr(unsafe.Pointer(&user))); ok != 0 {
		r.cpuTotal = filetime(kernel) + filetime(user)
		r.cpuBusy = r.cpuTotal - filetime(idle)
		r.cpuUser = filetime(user)
	}
	m := memoryStatusEx{length: uint32(unsafe.Sizeof(memoryStatusEx{}))}
	if ok, _, _ := globalMemoryStatusEx.Call(uintptr(unsafe.Pointer(&m))); ok != 0 {
		r.memTotal, r.memUsed = m.totalPhys, m.totalPhys-m.availPhys
	}
	if ms, _, _ := getTickCount64.Call(); ms != 0 {
		r.uptime = float64(ms) / 1000
	}
	drive := os.Getenv("SystemDrive")
	if drive == "" {
		drive = "C:"
	}
	if p, err := windows.UTF16PtrFromString(drive + `\`); err == nil {
		var free, total, totalFree uint64
		if windows.GetDiskFreeSpaceEx(p, &free, &total, &totalFree) == nil {
			r.diskTotal, r.diskUsed = total, total-totalFree
		}
	}
	var table *windows.MibIfTable2
	if windows.GetIfTable2Ex(0, &table) == nil && table != nil {
		rows := unsafe.Slice(&table.Table[0], table.NumEntries)
		for _, row := range rows {
			if row.Type == windows.IF_TYPE_SOFTWARE_LOOPBACK || row.OperStatus != windows.IfOperStatusUp || row.InterfaceAndOperStatusFlags&1 == 0 {
				continue
			}
			r.rx, r.tx = r.rx+row.InOctets, r.tx+row.OutOctets
			r.packetsIn, r.packetsOut = r.packetsIn+row.InUcastPkts+row.InNUcastPkts, r.packetsOut+row.OutUcastPkts+row.OutNUcastPkts
			r.links = append(r.links, Link{Name: windows.UTF16ToString(row.Alias[:]), Rx: row.InOctets, Tx: row.OutOctets})
		}
		windows.FreeMibTable(unsafe.Pointer(table))
	}
	r.cores = coreReadings()
	r.cached = systemCache()
	r.fetched, r.written = diskBytes()
	r.procs = processes()
	return r
}

// processes reads every program it may open: its CPU time, in the 100ns units GetSystemTimes counts in,
// and its working set.
func processes() map[int]procTimes {
	out := map[int]procTimes{}
	eachProcess(func(entry *windows.ProcessEntry32) {
		pid := entry.ProcessID
		if pid == 0 {
			return
		}
		p := procTimes{name: windows.UTF16ToString(entry.ExeFile[:]), threads: int(entry.Threads)}
		if h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid); err == nil {
			var created, exited, kernel, user windows.Filetime
			if windows.GetProcessTimes(h, &created, &exited, &kernel, &user) == nil {
				p.cpu = filetime(kernel) + filetime(user)
				p.seconds = float64(p.cpu) / filetimePerSecond
				p.user = owners.of(int(pid), filetime(created), h)
			}
			mem := processMemoryCounters{cb: uint32(unsafe.Sizeof(processMemoryCounters{}))}
			if ok, _, _ := getProcessMemoryInfo.Call(uintptr(h), uintptr(unsafe.Pointer(&mem)), uintptr(mem.cb)); ok != 0 {
				p.mem = uint64(mem.workingSetSize)
			}
			p.read, p.written = diskUse(h)
			windows.CloseHandle(h)
		}
		out[int(pid)] = p
	})
	owners.forget(out)
	return out
}

func eachProcess(do func(*windows.ProcessEntry32)) {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return
	}
	defer windows.CloseHandle(snap)
	entry := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	for err := windows.Process32First(snap, &entry); err == nil; err = windows.Process32Next(snap, &entry) {
		do(&entry)
	}
}
