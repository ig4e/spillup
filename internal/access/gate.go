package access

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/atomicfile"
)

const (
	// visitLasts is how long after its last use an approved visit ends.
	visitLasts = 15 * time.Minute
	// askingLasts is how long a question stays open once the device stops waiting for it.
	askingLasts = 2 * time.Minute
	// refusalLasts keeps a refused device, which retries by itself, from asking again at once.
	refusalLasts = time.Minute
	maxPending   = 32
)

// Request is a device waiting for the user to let it in.
type Request struct {
	ID         string     `json:"id"`
	Device     string     `json:"device"`
	Capability Capability `json:"capability"`
	Asked      time.Time  `json:"asked"`
}

// Remembered is a device let in for good.
type Remembered struct {
	Device     string     `json:"device"`
	Capability Capability `json:"capability"`
	Since      time.Time  `json:"since"`
}

type key struct {
	device     string
	capability Capability
}

type pending struct {
	Request
	seen time.Time
}

// Gate is one machine's door. Visits and questions last as long as the service; remembered devices are kept on disk.
type Gate struct {
	path string
	// OnAsk is told about each new question, once; it must not block.
	OnAsk func(Request)

	mu       sync.Mutex
	asking   map[key]*pending
	visits   map[key]time.Time
	refusals map[key]time.Time
}

func NewGate(path string) *Gate {
	return &Gate{path: path, asking: map[key]*pending{}, visits: map[key]time.Time{}, refusals: map[key]time.Time{}}
}

type state struct {
	Remembered []Remembered `json:"remembered"`
}

var ErrTooMany = errors.New("too many devices are waiting for an answer already")

var ErrGone = errors.New("that request is no longer waiting")

// Check answers a device now, opening a question when the user must decide.
func (g *Gate) Check(now time.Time, m Mode, device string, local bool, c Capability) (Verdict, Request, error) {
	g.mu.Lock()
	k := key{strings.ToLower(device), c}
	g.forgetOld(now)
	facts := known{visiting: g.visits[k].After(now)}
	if m == Once {
		facts.remembered = g.isRemembered(k)
	}
	verdict := decide(m, local, facts)
	if verdict == Allow && facts.visiting {
		g.visits[k] = now.Add(visitLasts)
	}
	if verdict != Ask {
		g.mu.Unlock()
		return verdict, Request{}, nil
	}
	if g.refusals[k].After(now) {
		g.mu.Unlock()
		return Deny, Request{}, nil
	}
	if p, ok := g.asking[k]; ok {
		p.seen = now
		g.mu.Unlock()
		return Ask, p.Request, nil
	}
	if len(g.asking) >= maxPending {
		g.mu.Unlock()
		return Deny, Request{}, ErrTooMany
	}
	req := Request{ID: rand.Text(), Device: device, Capability: c, Asked: now}
	g.asking[k] = &pending{Request: req, seen: now}
	tell := g.OnAsk
	g.mu.Unlock()
	if tell != nil {
		tell(req)
	}
	return Ask, req, nil
}

// Answer settles a question: an approval starts a visit, and is remembered when the mode asks only once.
func (g *Gate) Answer(now time.Time, id string, allow bool, m func(Capability) Mode) (Request, error) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.forgetOld(now)
	for k, p := range g.asking {
		if p.ID != id {
			continue
		}
		if !allow {
			delete(g.asking, k)
			g.refusals[k] = now.Add(refusalLasts)
			return p.Request, nil
		}
		if m(k.capability) == Once {
			if err := g.remember(now, p.Request); err != nil {
				return p.Request, err
			}
		}
		delete(g.asking, k)
		g.visits[k] = now.Add(visitLasts)
		return p.Request, nil
	}
	return Request{}, ErrGone
}

// Waiting are the open questions, oldest first.
func (g *Gate) Waiting(now time.Time) []Request {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.forgetOld(now)
	out := make([]Request, 0, len(g.asking))
	for _, p := range g.asking {
		out = append(out, p.Request)
	}
	slices.SortFunc(out, func(a, b Request) int { return a.Asked.Compare(b.Asked) })
	return out
}

func (g *Gate) Remembered() []Remembered {
	g.mu.Lock()
	defer g.mu.Unlock()
	return g.load().Remembered
}

// Forget drops everything a device was allowed, so its next visit asks again.
func (g *Gate) Forget(device string) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	for k := range g.visits {
		if strings.EqualFold(k.device, device) {
			delete(g.visits, k)
		}
	}
	st := g.load()
	st.Remembered = slices.DeleteFunc(st.Remembered, func(r Remembered) bool { return strings.EqualFold(r.Device, device) })
	return g.save(st)
}

// EndVisits makes a stricter policy count at once for devices already inside.
func (g *Gate) EndVisits() {
	g.mu.Lock()
	defer g.mu.Unlock()
	clear(g.visits)
}

func (g *Gate) forgetOld(now time.Time) {
	for k, p := range g.asking {
		if now.Sub(p.seen) > askingLasts {
			delete(g.asking, k)
		}
	}
	for _, until := range []map[key]time.Time{g.visits, g.refusals} {
		for k, t := range until {
			if !t.After(now) {
				delete(until, k)
			}
		}
	}
}

func (g *Gate) isRemembered(k key) bool {
	return slices.ContainsFunc(g.load().Remembered, func(r Remembered) bool {
		return strings.EqualFold(r.Device, k.device) && r.Capability == k.capability
	})
}

func (g *Gate) remember(now time.Time, r Request) error {
	st := g.load()
	st.Remembered = append(st.Remembered, Remembered{Device: r.Device, Capability: r.Capability, Since: now})
	return g.save(st)
}

// load treats an unreadable file as nobody remembered: the gate then asks again, never lets in.
func (g *Gate) load() state {
	st := state{Remembered: []Remembered{}}
	data, err := os.ReadFile(g.path)
	if err != nil || json.Unmarshal(data, &st) != nil || st.Remembered == nil {
		return state{Remembered: []Remembered{}}
	}
	return st
}

func (g *Gate) save(st state) error {
	data, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(g.path), 0o700); err != nil {
		return err
	}
	return atomicfile.Write(g.path, append(data, '\n'), 0o600)
}
