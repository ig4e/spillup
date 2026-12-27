package t3code

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/darkyeg/spinup/internal/tailnet"
)

func TestDescribeAccessNamesDevicesAndKeepsTheirDates(t *testing.T) {
	now := time.Date(2026, 12, 27, 12, 0, 0, 0, time.UTC)
	st := tailnet.Status{
		Self: tailnet.Node{Name: "laptop", IP: "100.64.0.1", UserID: 1},
		Peers: []tailnet.Node{
			{Name: "phone", IP: "100.64.0.2", UserID: 1, OS: "android"},
			{Name: "desktop", IP: "100.64.0.3", DNSName: "desktop.tail1.ts.net", UserID: 1, OS: "windows"},
			{Name: "stranger", IP: "100.64.0.9", UserID: 2, OS: "ios"},
		},
	}
	var sessions []rawSession
	if err := json.Unmarshal([]byte(`[
		{"sessionId":"a","subject":"one-time-token","issuedAt":"2026-12-01T00:00:00Z","expiresAt":"2026-12-30T00:00:00Z","client":{"deviceType":"mobile","ipAddress":"100.64.0.2"}},
		{"sessionId":"b","subject":"mcp-client","issuedAt":"2026-12-01T00:00:00Z","expiresAt":"2027-01-20T00:00:00Z","client":{"label":"T3 Code","deviceType":"bot","ipAddress":"100.64.0.3"}},
		{"sessionId":"c","subject":"one-time-token","issuedAt":"2026-12-01T00:00:00Z","expiresAt":"2027-01-10T00:00:00Z","client":{"deviceType":"unknown","ipAddress":"100.64.0.9"}},
		{"sessionId":"cli","subject":"cli","issuedAt":"2026-12-01T00:00:00Z","expiresAt":"2027-01-10T00:00:00Z","client":{"label":"spillup"}},
		{"sessionId":"old","subject":"one-time-token","issuedAt":"2026-11-01T00:00:00Z","expiresAt":"2026-12-01T00:00:00Z","client":{"deviceType":"mobile"}}
	]`), &sessions); err != nil {
		t.Fatal(err)
	}
	links := []rawLink{{EnvironmentID: "e", URLs: []string{"http://desktop.tail1.ts.net:3773"}, Status: "expired", Expires: now.Add(-time.Hour)}}
	codes := []rawCode{{ID: "live", Expires: now.Add(time.Minute)}, {ID: "dead", Expires: now.Add(-time.Minute)}}

	got := describeAccess(sessions, links, codes, st, now)
	if len(got.Clients) != 3 {
		t.Fatalf("clients = %+v, want the three that haven't expired", got.Clients)
	}
	byID := map[string]Client{}
	for _, c := range got.Clients {
		byID[c.ID] = c
	}
	if c := byID["a"]; c.Kind != KindPhone || c.Device != "phone" || !c.Expires.Equal(time.Date(2026, 12, 30, 0, 0, 0, 0, time.UTC)) {
		t.Errorf("phone = %+v", c)
	}
	if c := byID["b"]; c.Kind != KindAgents || c.Device != "desktop" {
		t.Errorf("agents = %+v", c)
	}
	if c := byID["c"]; c.Device != "" {
		t.Errorf("named somebody else's device: %+v", c)
	}
	if len(got.Links) != 1 || got.Links[0].Device != "desktop" || got.Links[0].Status != "expired" {
		t.Errorf("links = %+v, want the expired one kept so it can be renewed", got.Links)
	}
	if len(got.Codes) != 1 || got.Codes[0].ID != "live" {
		t.Errorf("codes = %+v", got.Codes)
	}
}

func TestIDsFromTheDashboardCannotBeFlags(t *testing.T) {
	for id, want := range map[string]bool{
		"84d4bdde-27fe-4ab9-8b57-b5417feebf35": true, "": false, "--help": false, "-x": false, "a b": false, "a;b": false, "../x": false,
	} {
		if validID(id) != want {
			t.Errorf("validID(%q) = %v", id, !want)
		}
	}
}
