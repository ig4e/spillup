// Package wake starts a sleeping computer from another one on the same network, with Wake-on-LAN.
package wake

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"net/netip"
)

// discard is the port magic packets go to by custom; nothing has to listen there.
const discard = 9

// localBit marks an address software made up, as for a virtual or a randomised card, which can't wake anything.
const localBit = 0x02

var tailscaleRange = netip.MustParsePrefix("100.64.0.0/10")

// Cards are the network cards of this computer another one could wake it by.
func Cards() []string {
	out := []string{}
	for _, c := range lan() {
		if len(c.mac) == 6 && c.mac[0]&localBit == 0 {
			out = append(out, c.mac.String())
		}
	}
	return out
}

type card struct {
	mac       net.HardwareAddr
	broadcast net.IP
}

func lan() []card {
	all, err := net.Interfaces()
	if err != nil {
		return nil
	}
	var out []card
	for _, i := range all {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagBroadcast == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok {
				if to := broadcastOf(n); to != nil {
					out = append(out, card{i.HardwareAddr, to})
					break
				}
			}
		}
	}
	return out
}

// broadcastOf is where a packet reaches everyone on an IPv4 network, or nil for one with nobody else on it.
func broadcastOf(n *net.IPNet) net.IP {
	ip := n.IP.To4()
	if ip == nil || len(n.Mask) != net.IPv4len {
		return nil
	}
	if addr, _ := netip.AddrFromSlice(ip); tailscaleRange.Contains(addr) || !addr.IsPrivate() {
		return nil
	}
	if ones, _ := n.Mask.Size(); ones >= 31 {
		return nil
	}
	to := make(net.IP, net.IPv4len)
	for i := range to {
		to[i] = ip[i] | ^n.Mask[i]
	}
	return to
}

// Packet is what a sleeping card looks for: six bytes of ones, then its own address sixteen times.
func Packet(mac string) ([]byte, error) {
	hw, err := net.ParseMAC(mac)
	if err != nil || len(hw) != 6 {
		return nil, fmt.Errorf("%q isn't a network card's address", mac)
	}
	return append(bytes.Repeat([]byte{0xff}, 6), bytes.Repeat(hw, 16)...), nil
}

// Send calls the cards on every network this computer is on.
func Send(macs []string) error {
	networks := lan()
	if len(networks) == 0 {
		return errors.New("this machine isn't on a local network")
	}
	sent := false
	for _, mac := range macs {
		packet, err := Packet(mac)
		if err != nil {
			return err
		}
		for _, n := range networks {
			sent = sendTo(&net.UDPAddr{IP: n.broadcast, Port: discard}, packet) == nil || sent
		}
	}
	if !sent {
		return errors.New("the local network took no wake call")
	}
	return nil
}

func sendTo(to *net.UDPAddr, packet []byte) error {
	conn, err := net.DialUDP("udp4", nil, to)
	if err != nil {
		return err
	}
	defer conn.Close()
	_, err = conn.Write(packet)
	return err
}
