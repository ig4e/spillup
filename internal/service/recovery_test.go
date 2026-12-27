package service

import (
	"strings"
	"testing"

	"github.com/darkyeg/spinup/internal/config"
)

func TestALeaderWhoseTailscaleGoesSilentSaysItIsRecoveringAndTakesTheAccountsBack(t *testing.T) {
	tn := newTestTailnet(t)
	hub := tn.add("hub", config.HoldHub)
	tn.start(hub)
	defer tn.shutDown(hub)
	tn.waitFor("the hub leads", tn.leaderIs("hub"))
	if r := hub.m.Report(); r.Recovering {
		t.Error("a leading machine says it is recovering")
	}

	tn.net.setSilent("hub", true)
	tn.waitFor("the hub lets go", func() bool { return !hub.m.Report().Leading })
	tn.waitFor("it says why", func() bool {
		r := hub.m.Report()
		return r.Recovering && r.Leader == "hub" && strings.Contains(r.Waiting, "come back by themselves")
	})

	tn.net.setSilent("hub", false)
	tn.waitFor("the hub leads again", tn.leaderIs("hub"))
	if r := hub.m.Report(); r.Recovering || r.Waiting != "" {
		t.Errorf("after recovery: recovering %v, waiting %q", r.Recovering, r.Waiting)
	}
	if most := tn.most.Load(); most > 1 {
		t.Errorf("%d proxies ran at once", most)
	}
}
