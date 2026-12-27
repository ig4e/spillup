package sysinfo

import (
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"syscall"
)

const sectorSize = 512

// wholeDisk leaves out partitions, whose bytes their disk counts too, and the virtual disks on top of them.
var wholeDisk = regexp.MustCompile(`^(sd[a-z]+|vd[a-z]+|xvd[a-z]+|nvme\d+n\d+|mmcblk\d+)$`)

func diskBytes() (read, written uint64) {
	data, err := os.ReadFile("/proc/diskstats")
	if err != nil {
		return 0, 0
	}
	for _, line := range strings.Split(string(data), "\n") {
		f := strings.Fields(line)
		if len(f) < 10 || !wholeDisk.MatchString(f[2]) {
			continue
		}
		in, _ := strconv.ParseUint(f[5], 10, 64)
		out, _ := strconv.ParseUint(f[9], 10, 64)
		read, written = read+in*sectorSize, written+out*sectorSize
	}
	return read, written
}

// cpuSensor finds the processor's thermometer once: the drivers of AMD, Intel and ARM boards.
var cpuSensor = sync.OnceValue(func() string {
	names, _ := filepath.Glob("/sys/class/hwmon/hwmon*/name")
	for _, name := range names {
		switch text(name) {
		case "k10temp", "zenpower", "coretemp", "cpu_thermal":
			return filepath.Join(filepath.Dir(name), "temp1_input")
		}
	}
	return ""
})

func cpuTemp() float64 {
	if cpuSensor() == "" {
		return 0
	}
	milli, _ := strconv.ParseFloat(text(cpuSensor()), 64)
	return milli / 1000
}

func readBattery() *Battery {
	found, _ := filepath.Glob("/sys/class/power_supply/BAT*/capacity")
	if len(found) == 0 {
		return nil
	}
	percent, err := strconv.ParseFloat(text(found[0]), 64)
	if err != nil {
		return nil
	}
	return &Battery{Percent: percent, Charging: text(filepath.Join(filepath.Dir(found[0]), "status")) == "Charging"}
}

func text(path string) string {
	data, _ := os.ReadFile(path)
	return strings.TrimSpace(string(data))
}

// readVolumes lists each real disk once, however many places it's mounted at.
func readVolumes() []Volume {
	data, err := os.ReadFile("/proc/self/mounts")
	if err != nil {
		return nil
	}
	var out []Volume
	seen := map[string]bool{}
	for _, line := range strings.Split(string(data), "\n") {
		f := strings.Fields(line)
		if len(f) < 3 || !strings.HasPrefix(f[0], "/dev/") || strings.HasPrefix(f[0], "/dev/loop") || seen[f[0]] {
			continue
		}
		seen[f[0]] = true
		var fs syscall.Statfs_t
		if syscall.Statfs(f[1], &fs) != nil || fs.Blocks == 0 {
			continue
		}
		total := fs.Blocks * uint64(fs.Bsize)
		out = append(out, Volume{Name: f[1], Total: total, Used: total - fs.Bavail*uint64(fs.Bsize)})
	}
	return out
}
