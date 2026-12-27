package sysinfo

import (
	"os"
	"slices"
	"strconv"
	"strings"
)

// tunnels are the virtual cards worth naming; the rest belong to containers and bridges.
var tunnels = []string{"tailscale", "wg", "tun"}

// readNetwork adds up the machine's real cards: what a tunnel or a container moves goes through them too.
func (r *reading) readNetwork() {
	data, err := os.ReadFile("/proc/net/dev")
	if err != nil {
		return
	}
	for _, line := range strings.Split(string(data), "\n") {
		name, rest, ok := strings.Cut(line, ":")
		f := strings.Fields(rest)
		if name = strings.TrimSpace(name); !ok || name == "lo" || len(f) < 10 {
			continue
		}
		n := func(i int) uint64 { v, _ := strconv.ParseUint(f[i], 10, 64); return v }
		_, err := os.Stat("/sys/class/net/" + name + "/device")
		card := err == nil
		if card {
			r.rx, r.tx = r.rx+n(0), r.tx+n(8)
			r.packetsIn, r.packetsOut = r.packetsIn+n(1), r.packetsOut+n(9)
		}
		if card || slices.ContainsFunc(tunnels, func(t string) bool { return strings.HasPrefix(name, t) }) {
			r.links = append(r.links, Link{Name: name, Rx: n(0), Tx: n(8)})
		}
	}
}
