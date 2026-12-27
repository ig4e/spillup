package wake

import (
	"bytes"
	"net"
	"testing"
	"time"
)

func TestPacket(t *testing.T) {
	p, err := Packet("aa:bb:cc:00:11:22")
	if err != nil || len(p) != 102 || !bytes.HasPrefix(p, bytes.Repeat([]byte{0xff}, 6)) || !bytes.HasSuffix(p, []byte{0xaa, 0xbb, 0xcc, 0, 0x11, 0x22}) {
		t.Fatalf("packet %x, %v", p, err)
	}
	for _, bad := range []string{"", "aa:bb", "00:00:00:00:00:00:00:00", "$(reboot)"} {
		if _, err := Packet(bad); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
}

func TestBroadcastIsForLocalNetworks(t *testing.T) {
	for cidr, want := range map[string]string{"192.168.1.20/24": "192.168.1.255", "10.1.2.3/8": "10.255.255.255", "100.64.0.7/10": "<nil>", "8.8.8.8/24": "<nil>", "10.0.0.1/32": "<nil>", "fd00::1/64": "<nil>"} {
		ip, n, err := net.ParseCIDR(cidr)
		if err != nil {
			t.Fatal(err)
		}
		n.IP = ip
		if ip4 := ip.To4(); ip4 != nil {
			n.IP = ip4
		}
		if got := broadcastOf(n).String(); got != want {
			t.Errorf("%s: %s, want %s", cidr, got, want)
		}
	}
}

func TestSendToArrives(t *testing.T) {
	l, err := net.ListenUDP("udp4", &net.UDPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	want, _ := Packet("aa:bb:cc:00:11:22")
	if err := sendTo(l.LocalAddr().(*net.UDPAddr), want); err != nil {
		t.Fatal(err)
	}
	_ = l.SetReadDeadline(time.Now().Add(2 * time.Second))
	got := make([]byte, 200)
	n, err := l.Read(got)
	if err != nil || !bytes.Equal(got[:n], want) {
		t.Fatalf("got %x, %v", got[:n], err)
	}
}
