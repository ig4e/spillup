package t3code

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/tailnet"
)

// Access is who can reach a T3 Code, and which other T3 Codes its agents reach. T3 gives each 30 days and starts
// them again on use, so one that is left alone ends without a word; showing the dates is the point of this.
type Access struct {
	Clients []Client `json:"clients"`
	Links   []Link   `json:"links"`
	Codes   []Code   `json:"codes"`
}

// ClientKind is what signed in: a person's device, or another machine's agents.
type ClientKind string

const (
	KindPhone   ClientKind = "phone"
	KindTablet  ClientKind = "tablet"
	KindDesktop ClientKind = "desktop"
	KindAgents  ClientKind = "agents"
)

type Client struct {
	ID    string     `json:"id"`
	Kind  ClientKind `json:"kind"`
	Label string     `json:"label,omitempty"`
	OS    string     `json:"os,omitempty"`
	// Device is its Tailscale name, when the address it came from is one of your devices.
	Device    string     `json:"device,omitempty"`
	Connected bool       `json:"connected,omitempty"`
	Since     time.Time  `json:"since"`
	LastUsed  *time.Time `json:"last_used,omitempty"`
	Expires   time.Time  `json:"expires"`
}

// Link is another T3 Code this one's agents work on.
type Link struct {
	EnvironmentID string     `json:"environment_id"`
	Label         string     `json:"label"`
	Device        string     `json:"device,omitempty"`
	URLs          []string   `json:"urls"`
	Access        string     `json:"access"`
	Status        string     `json:"status"`
	LastUsed      *time.Time `json:"last_used,omitempty"`
	Expires       time.Time  `json:"expires"`
}

// Code is a pairing code nobody has used yet.
type Code struct {
	ID      string    `json:"id"`
	Label   string    `json:"label,omitempty"`
	Expires time.Time `json:"expires"`
}

type rawSession struct {
	ID        string     `json:"sessionId"`
	Subject   string     `json:"subject"`
	Connected bool       `json:"connected"`
	Issued    time.Time  `json:"issuedAt"`
	Expires   time.Time  `json:"expiresAt"`
	LastUsed  *time.Time `json:"lastConnectedAt"`
	Client    struct {
		Label string `json:"label"`
		Type  string `json:"deviceType"`
		OS    string `json:"os"`
		IP    string `json:"ipAddress"`
	} `json:"client"`
}

type rawLink struct {
	EnvironmentID string     `json:"environmentId"`
	Label         string     `json:"label"`
	URLs          []string   `json:"urls"`
	Access        string     `json:"access"`
	Status        string     `json:"status"`
	LastReached   *time.Time `json:"lastReachedAt"`
	Expires       time.Time  `json:"expiresAt"`
}

type rawCode struct {
	ID      string    `json:"id"`
	Label   string    `json:"label"`
	Expires time.Time `json:"expiresAt"`
}

// Access reads clients, links and unused codes at once: each is its own `t3` process.
func (t T3) Access(ctx context.Context, st tailnet.Status) (Access, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var sessions []rawSession
	var links []rawLink
	var codes []rawCode
	var errs [3]error
	var wg sync.WaitGroup
	wg.Go(func() { errs[0] = t.readJSON(ctx, &sessions, "auth", "session", "list", "--json") })
	wg.Go(func() { errs[1] = t.readJSON(ctx, &links, "environment", "list", "--json") })
	wg.Go(func() { errs[2] = t.readJSON(ctx, &codes, "auth", "pairing", "list", "--json") })
	wg.Wait()
	if err := errors.Join(errs[:2]...); err != nil {
		return Access{}, err
	}
	return describeAccess(sessions, links, codes, st, time.Now()), nil
}

func (t T3) readJSON(ctx context.Context, out any, args ...string) error {
	data, err := t.run(ctx, args...)
	if err != nil {
		return err
	}
	if json.Unmarshal(data, out) != nil {
		return errors.New("t3 " + strings.Join(args[:len(args)-1], " ") + " printed something spillup can't read")
	}
	return nil
}

func describeAccess(sessions []rawSession, links []rawLink, codes []rawCode, st tailnet.Status, now time.Time) Access {
	out := Access{Clients: []Client{}, Links: []Link{}, Codes: []Code{}}
	for _, s := range sessions {
		if s.ID == "" || !s.Expires.After(now) || s.Subject == cliSubject {
			continue
		}
		peer := deviceAt(st, s.Client.IP)
		out.Clients = append(out.Clients, Client{
			ID: s.ID, Kind: kindOf(s, peer), Label: s.Client.Label, OS: s.Client.OS, Device: peer.Name,
			Connected: s.Connected, Since: s.Issued, LastUsed: s.LastUsed, Expires: s.Expires,
		})
	}
	slices.SortFunc(out.Clients, func(a, b Client) int { return b.Expires.Compare(a.Expires) })
	for _, l := range links {
		out.Links = append(out.Links, Link{
			EnvironmentID: l.EnvironmentID, Label: l.Label, Device: deviceLinked(st, l.URLs), URLs: append([]string{}, l.URLs...),
			Access: l.Access, Status: l.Status, LastUsed: l.LastReached, Expires: l.Expires,
		})
	}
	for _, c := range codes {
		if c.Expires.After(now) {
			out.Codes = append(out.Codes, Code{ID: c.ID, Label: c.Label, Expires: c.Expires})
		}
	}
	return out
}

func kindOf(s rawSession, peer tailnet.Node) ClientKind {
	switch {
	case s.Client.Type == "bot" || s.Subject == "mcp-client":
		return KindAgents
	case s.Client.Type == "tablet":
		return KindTablet
	case s.Client.Type == "mobile" || peer.Mobile():
		return KindPhone
	}
	return KindDesktop
}

func deviceAt(st tailnet.Status, ip string) tailnet.Node {
	addr, err := netip.ParseAddr(ip)
	if err != nil {
		return tailnet.Node{}
	}
	ip = addr.Unmap().String()
	if ip == st.Self.IP || ip == st.Self.IPv6 {
		return st.Self
	}
	peer, ok := st.PeerByIP(ip)
	if !ok || !st.SameOwner(peer) {
		return tailnet.Node{}
	}
	return peer
}

// deviceLinked names the machine a link's addresses belong to.
func deviceLinked(st tailnet.Status, urls []string) string {
	links, _ := json.Marshal([]environmentLink{{URLs: urls}})
	for _, p := range st.Peers {
		if LinksTo(string(links), "", p.IP, p.IPv6, p.Name, p.DNSName) {
			return p.Name
		}
	}
	return ""
}

// CodeWaiting reports whether a pairing code is still unused; T3 drops it from the list once a device takes it.
func (t T3) CodeWaiting(ctx context.Context, id string) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var codes []rawCode
	if err := t.readJSON(ctx, &codes, "auth", "pairing", "list", "--json"); err != nil {
		return false, err
	}
	return slices.ContainsFunc(codes, func(c rawCode) bool { return c.ID == id }), nil
}

var errBadID = errors.New("that isn't an ID T3 Code gave")

// validID keeps an ID from the dashboard from being read as a flag by `t3`.
func validID(id string) bool {
	return id != "" && len(id) <= 128 && !strings.HasPrefix(id, "-") && !strings.ContainsFunc(id, func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || strings.ContainsRune("-_:.", r))
	})
}

// Revoke signs a client out of this T3 Code.
func (t T3) Revoke(ctx context.Context, sessionID string) error {
	if !validID(sessionID) {
		return errBadID
	}
	_, err := t.run(ctx, "auth", "session", "revoke", sessionID)
	return err
}

// Unlink forgets another T3 Code, and ends this one's session there when it answers.
func (t T3) Unlink(ctx context.Context, environmentID string) error {
	if !validID(environmentID) {
		return errBadID
	}
	_, err := t.run(ctx, "environment", "unlink", environmentID)
	return err
}

// endingWithin is how far ahead a sign-in that nobody uses is worth a warning.
const endingWithin = 5 * 24 * time.Hour

// Ending names what stops working soon: T3 starts the 30 days again on use, so these have sat idle.
func (a Access) Ending(now time.Time) []string {
	var out []string
	add := func(name string, expires time.Time) {
		if left := expires.Sub(now); left < endingWithin {
			days := max(int(left.Hours()/24), 0)
			out = append(out, fmt.Sprintf("%s (%d days)", name, days))
		}
	}
	for _, c := range a.Clients {
		if c.Kind == KindAgents {
			continue // the machine it belongs to reports that link itself
		}
		add(cmp.Or(c.Device, c.Label, string(c.Kind)), c.Expires)
	}
	for _, l := range a.Links {
		add("link to "+cmp.Or(l.Device, l.Label), l.Expires)
	}
	return out
}
