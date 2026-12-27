// Package access decides what your other devices may do on this machine. The rules are pure; Gate keeps the
// questions waiting for an answer and the devices already let in.
package access

import (
	"fmt"
	"slices"
)

// Capability is something another device can ask to do here.
type Capability string

const (
	Dashboard Capability = "dashboard" // see this machine's dashboard
	Control   Capability = "control"   // change things from it
	Terminal  Capability = "terminal"
	Files     Capability = "files"
	Desktop   Capability = "desktop"
	Clipboard Capability = "clipboard"
)

var Capabilities = []Capability{Dashboard, Control, Terminal, Files, Desktop, Clipboard}

// Mode is how a capability answers a device signed in to your Tailscale account; nobody else's ever gets this far.
type Mode string

const (
	Trust  Mode = "trust"  // every one of your devices
	Local  Mode = "local"  // yours on this machine's own network; asks for the others each time
	Once   Mode = "once"   // asks the first time, then remembers the device
	Always Mode = "always" // asks on every visit
	Off    Mode = "off"
)

var Modes = []Mode{Trust, Local, Once, Always, Off}

// Policy holds the modes the user chose; a capability without one is trusted.
type Policy map[Capability]Mode

func (p Policy) Mode(c Capability) Mode {
	if m, ok := p[c]; ok && slices.Contains(Modes, m) {
		return m
	}
	return Trust
}

func (p Policy) Validate() error {
	for c, m := range p {
		if !slices.Contains(Capabilities, c) {
			return fmt.Errorf("nothing called %q can be allowed", c)
		}
		if !slices.Contains(Modes, m) {
			return fmt.Errorf("no way to allow %s called %q", c, m)
		}
	}
	return nil
}

type Verdict int

const (
	Ask Verdict = iota // the zero value, so a forgotten case asks instead of allowing
	Allow
	Deny
)

// known is what the gate remembers about a device and a capability.
type known struct {
	remembered bool // let in once and kept
	visiting   bool // approved for a visit that hasn't ended
}

func decide(m Mode, local bool, k known) Verdict {
	switch m {
	case Trust:
		return Allow
	case Off:
		return Deny
	case Local:
		if local || k.visiting {
			return Allow
		}
	case Once:
		if k.remembered {
			return Allow
		}
	case Always:
		if k.visiting {
			return Allow
		}
	}
	return Ask
}
