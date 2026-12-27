package tailnet

import (
	"net/netip"
	"testing"
)

func TestOnlyADirectPathOnASharedNetworkIsLocal(t *testing.T) {
	home := []netip.Prefix{netip.MustParsePrefix("192.168.1.0/24"), netip.MustParsePrefix("fe80::/64")}
	for path, want := range map[string]bool{
		"192.168.1.5:43085":     true,
		"[fe80::1%wlan0]:41641": true,
		"192.168.2.5:43085":     false,
		"203.0.113.9:41641":     false,
		"100.64.0.7:41641":      false,
		"":                      false,
		"not an address":        false,
	} {
		if got := onNetworks(path, home); got != want {
			t.Errorf("%q: local %v, want %v", path, got, want)
		}
	}
	if onNetworks("192.168.1.5:43085", nil) {
		t.Error("a machine on no network called a peer local")
	}
}
