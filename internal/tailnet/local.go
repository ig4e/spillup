package tailnet

import (
	"net"
	"net/netip"
)

// OnThisNetwork reports whether the peer is reached directly at a private address on a network this machine is
// also on, such as the same Wi-Fi; a relayed or idle connection doesn't show, so it counts as elsewhere.
func (n Node) OnThisNetwork() bool { return onNetworks(n.Path, localNetworks()) }

func onNetworks(path string, networks []netip.Prefix) bool {
	addr, err := netip.ParseAddrPort(path)
	if err != nil {
		return false
	}
	ip := addr.Addr().Unmap().WithZone("")
	if !ip.IsPrivate() && !ip.IsLinkLocalUnicast() {
		return false
	}
	for _, network := range networks {
		if network.Contains(ip) {
			return true
		}
	}
	return false
}

func localNetworks() []netip.Prefix {
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return nil
	}
	var out []netip.Prefix
	for _, a := range addrs {
		if ipnet, ok := a.(*net.IPNet); ok {
			if p, err := netip.ParsePrefix(ipnet.String()); err == nil && (p.Addr().IsPrivate() || p.Addr().IsLinkLocalUnicast()) {
				out = append(out, p.Masked())
			}
		}
	}
	return out
}
