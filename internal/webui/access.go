package webui

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/config"
)

// DeviceHeader names, over the bridge, the device whose user asked; a call without it is a machine's own upkeep.
const DeviceHeader = "X-Spinup-Device"

// door is this machine's one gate: the local dashboard answers what the tailnet ones ask.
var door = sync.OnceValue(func() *access.Gate {
	return access.NewGate(filepath.Join(config.StateDir(), "access.json"))
})

// promptWatch is how soon an open prompt notices that the question was answered in a dashboard.
const promptWatch = time.Second

// PromptForAccess has prompt ask the user at this machine about each device that starts waiting. Its ctx ends when
// the question is settled another way; answered is false when the prompt couldn't be shown.
func PromptForAccess(policy func() access.Policy, prompt func(ctx context.Context, question string) (allow, answered bool)) {
	gate := door()
	gate.OnAsk = func(q access.Request) {
		go func() {
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			go func() {
				defer cancel()
				for waitingFor(gate, q.ID) {
					select {
					case <-ctx.Done():
						return
					case <-time.After(promptWatch):
					}
				}
			}()
			allow, answered := prompt(ctx, q.Device+" is asking for "+doing[q.Capability]+" on this computer. Allow it?")
			if answered {
				_, _ = gate.Answer(time.Now(), q.ID, allow, policy().Mode)
			}
		}()
	}
}

func waitingFor(gate *access.Gate, id string) bool {
	return slices.ContainsFunc(gate.Waiting(time.Now()), func(q access.Request) bool { return q.ID == id })
}

// Refusal is a machine that didn't let a device do something: not yet, while its user is asked, or not at all.
type Refusal struct {
	Machine    string            `json:"machine"`
	Capability access.Capability `json:"capability"`
	Device     string            `json:"device"`
	// Waiting: the user there is being asked; the same call works once they allow it.
	Waiting bool `json:"waiting"`
	// Password: this machine keeps the dashboard password, which also answers.
	Password bool `json:"password,omitempty"`
}

var doing = map[access.Capability]string{
	access.Dashboard: "the dashboard", access.Control: "changing settings", access.Terminal: "a terminal",
	access.Files: "files", access.Desktop: "remote desktop", access.Clipboard: "the clipboard",
}

func (r *Refusal) Error() string {
	where := r.Machine
	if where == "" {
		where = "that machine"
	}
	if r.Waiting {
		return where + " is asking its user to allow " + doing[r.Capability] + " from " + r.Device
	}
	return where + " doesn't allow " + doing[r.Capability] + " from " + r.Device + ". Change it in Security there"
}

type refusalBody struct {
	api.Error
	Access *Refusal `json:"access"`
}

func writeRefusal(w http.ResponseWriter, r *Refusal) {
	status := http.StatusForbidden
	if r.Waiting {
		status = http.StatusPreconditionRequired
	}
	body := refusalBody{Access: r}
	body.Error.Error.Message = r.Error()
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

// RefusalFrom reads another machine's refusal, or nil when the answer is something else.
func RefusalFrom(status int, body []byte) *Refusal {
	if status != http.StatusForbidden && status != http.StatusPreconditionRequired {
		return nil
	}
	var got refusalBody
	if json.Unmarshal(body, &got) != nil {
		return nil
	}
	return got.Access
}

// answerOr writes a refusal as one, and anything else as answer does.
func answerOr(w http.ResponseWriter, err error, done string) {
	var refused *Refusal
	if errors.As(err, &refused) {
		writeRefusal(w, refused)
		return
	}
	answer(w, err, done)
}

// caller is who is asking, as Tailscale vouches for them.
type caller struct {
	device string
	local  bool
	// here: the browser signed in on this machine.
	here bool
	// unnamed: another machine called without saying for whom, as its background work does.
	unnamed bool
}

type callerKey struct{}

// deviceOf names the device whose user made the request, for the next machine to judge.
func (s *Server) deviceOf(ctx context.Context) string {
	c, _ := ctx.Value(callerKey{}).(caller)
	if c.here {
		st, _ := s.tailnet.get(ctx, s.b.Tailnet)
		return st.Self.Name
	}
	return c.device
}

// callerOf leaves the local browser's device unnamed: finding it out waits for Tailscale, and the dashboard of a
// machine that lost Tailscale must still open there.
func (s *Server) callerOf(from reach, r *http.Request) caller {
	if from == browser {
		return caller{here: true}
	}
	st, _ := s.tailnet.get(r.Context(), s.b.Tailnet)
	named := r.Header.Get(DeviceHeader)
	unnamed := from == bridged && named == ""
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	peer, known := st.PeerByIP(ip)
	if ip != "" && (ip == st.Self.IP || ip == st.Self.IPv6) {
		return caller{device: st.Self.Name, local: true}
	}
	if from == bridged {
		if behind, ok := st.Peer(named); ok && st.SameOwner(behind) {
			peer, known = behind, true
		} else if named == st.Self.Name {
			return caller{device: named, local: true}
		}
	}
	if !known || !st.SameOwner(peer) {
		return caller{device: "an unknown device", unnamed: unnamed}
	}
	return caller{device: peer.Name, local: peer.OnThisNetwork(), unnamed: unnamed}
}

// ungated calls are part of asking itself, or how a machine's upkeep and a refused browser find out.
var ungated = map[string]bool{"GET access": true, "POST access/unlock": true}

// needs is what a call takes. Reading the dashboard is its own capability; every change is Control unless it is
// one of the things with a mode of their own. An open terminal is known only to who opened it, so only opening asks.
func needs(method, path string) (access.Capability, bool) {
	switch {
	case ungated[method+" "+path]:
		return "", false
	case path == "term":
		return access.Terminal, true
	case strings.HasPrefix(path, "term/"), path == "access/ask":
		return "", false
	case strings.HasPrefix(path, "files"):
		return access.Files, true
	case strings.HasPrefix(path, "host/clipboard"):
		return access.Clipboard, true
	case path == "processes/detail":
		// A program's command line can carry its keys.
		return access.Control, true
	case path == "remote/open", strings.HasPrefix(path, "remote/clipboard"):
		return access.Dashboard, true
	case method == http.MethodGet:
		return access.Dashboard, true
	}
	return access.Control, true
}

// upkeep are the changes machines make to each other by themselves; reading each other's dashboard is the rest.
// Any other call that leaves out its device is judged as the machine it came from.
var upkeep = map[string]bool{"t3/pair": true, "t3/link": true, "sunshine/pin": true, "update/rollout": true}

func (s *Server) gated(from reach, method, path string, h http.HandlerFunc) http.HandlerFunc {
	c, ask := needs(method, path)
	if !ask {
		return s.known(from, h)
	}
	asked := s.asks(from, c, h)
	if from != bridged || c != access.Dashboard && !upkeep[path] {
		return asked
	}
	return s.known(from, func(w http.ResponseWriter, r *http.Request) {
		if who, _ := r.Context().Value(callerKey{}).(caller); who.unnamed {
			h(w, r)
			return
		}
		asked(w, r)
	})
}

// known only names the caller, for handlers that decide by themselves.
func (s *Server) known(from reach, h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		h(w, r.WithContext(context.WithValue(r.Context(), callerKey{}, s.callerOf(from, r))))
	}
}

func (s *Server) asks(from reach, c access.Capability, h http.HandlerFunc) http.HandlerFunc {
	return s.known(from, func(w http.ResponseWriter, r *http.Request) {
		if refused := s.check(r.Context(), c); refused != nil {
			writeRefusal(w, refused)
			return
		}
		h(w, r)
	})
}

// check is nil when the caller may. Someone at this machine may do everything that isn't off.
func (s *Server) check(ctx context.Context, c access.Capability) *Refusal {
	who, _ := ctx.Value(callerKey{}).(caller)
	mode := s.b.Facts().Config.AccessPolicy().Mode(c)
	if who.here && (mode != access.Off || c == access.Dashboard || c == access.Control) {
		return nil
	}
	device := s.deviceOf(ctx)
	verdict, _, err := s.gate.Check(time.Now(), mode, device, who.local, c)
	if verdict == access.Allow {
		return nil
	}
	st, _ := s.tailnet.get(ctx, s.b.Tailnet)
	return &Refusal{Machine: st.Self.Name, Capability: c, Device: device,
		Waiting: verdict == access.Ask && err == nil, Password: s.keepsPassword()}
}

func (s *Server) keepsPassword() bool {
	keys, err := s.b.Keys()
	return err == nil && keys.ManagementPassword != ""
}

func (s *Server) accessRoutes(from reach, route func(string, string, http.HandlerFunc)) {
	route(http.MethodGet, "access", s.serveAccessState)
	route(http.MethodPost, "access", s.serveAccessPolicy)
	route(http.MethodPost, "access/answer", s.serveAccessAnswer)
	route(http.MethodPost, "access/forget", s.serveAccessForget)
	route(http.MethodPost, "access/ask", s.serveAccessAsk)
	route(http.MethodPost, "access/unlock", s.serveAccessUnlock)
}

// AccessState is a machine's door: how each capability is allowed, who is waiting and who is let in.
type AccessState struct {
	Machine    string                            `json:"machine"`
	Modes      map[access.Capability]access.Mode `json:"modes"`
	Waiting    []access.Request                  `json:"waiting"`
	Remembered []access.Remembered               `json:"remembered"`
	// Editable: this dashboard is at the machine, the only place its door is changed.
	Editable bool `json:"editable"`
}

func (s *Server) serveAccessState(w http.ResponseWriter, r *http.Request) {
	who, _ := r.Context().Value(callerKey{}).(caller)
	st, _ := s.tailnet.get(r.Context(), s.b.Tailnet)
	out := AccessState{Machine: st.Self.Name, Modes: s.b.Facts().Config.AccessPolicy(), Editable: who.here,
		Waiting: []access.Request{}, Remembered: []access.Remembered{}}
	if who.here {
		out.Waiting, out.Remembered = s.gate.Waiting(time.Now()), s.gate.Remembered()
	}
	writeJSON(w, out)
}

func (s *Server) serveAccessPolicy(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Modes access.Policy `json:"modes"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	if err := req.Modes.Validate(); err != nil {
		writeError(w, http.StatusBadRequest, err.Error())
		return
	}
	next := s.b.Facts().Config.AccessPolicy()
	for c, m := range req.Modes {
		next[c] = m
	}
	err := s.b.SetAccessPolicy(next)
	if err == nil {
		s.gate.EndVisits()
	}
	answer(w, err, "Saved.")
}

func (s *Server) serveAccessAnswer(w http.ResponseWriter, r *http.Request) {
	var req struct {
		ID    string `json:"id"`
		Allow bool   `json:"allow"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	asked, err := s.gate.Answer(time.Now(), req.ID, req.Allow, s.b.Facts().Config.AccessPolicy().Mode)
	verb := "Refused "
	if req.Allow {
		verb = "Allowed "
	}
	answer(w, err, verb+asked.Device+".")
}

func (s *Server) serveAccessForget(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Device string `json:"device"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	answer(w, s.gate.Forget(req.Device), req.Device+" has to ask again.")
}

type askRequest struct {
	Capability access.Capability `json:"capability"`
	Password   string            `json:"password"`
}

func (req askRequest) known() bool {
	return access.Policy{req.Capability: access.Trust}.Validate() == nil
}

// serveAccessAsk is for what needs an answer before it starts, such as a download or a stream.
func (s *Server) serveAccessAsk(w http.ResponseWriter, r *http.Request) {
	var req askRequest
	if !decodeBody(w, r, &req) {
		return
	}
	if !req.known() {
		writeError(w, http.StatusBadRequest, "nothing by that name can be allowed")
		return
	}
	if refused := s.check(r.Context(), req.Capability); refused != nil {
		writeRefusal(w, refused)
		return
	}
	writeJSON(w, Done{Message: "Allowed."})
}

const (
	unlockTries = 5
	unlockEvery = time.Minute
)

// unlocks limits guesses at the dashboard password, for all devices together.
type unlocks struct {
	mu    sync.Mutex
	since time.Time
	tries int
}

func (u *unlocks) take(now time.Time) bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	if now.Sub(u.since) >= unlockEvery {
		u.since, u.tries = now, 0
	}
	u.tries++
	return u.tries <= unlockTries
}

// serveAccessUnlock lets the user answer from the waiting device itself, with the dashboard password, for when
// nobody is at the machine. It answers only a question that is already open, so what is off stays off.
func (s *Server) serveAccessUnlock(w http.ResponseWriter, r *http.Request) {
	var req askRequest
	if !decodeBody(w, r, &req) {
		return
	}
	who, _ := r.Context().Value(callerKey{}).(caller)
	keys, err := s.b.Keys()
	if err != nil || keys.ManagementPassword == "" {
		writeError(w, http.StatusConflict, "this machine doesn't keep the dashboard password: allow the device there")
		return
	}
	if !s.unlocks.take(time.Now()) {
		writeError(w, http.StatusTooManyRequests, "too many tries: wait a minute")
		return
	}
	if subtle.ConstantTimeCompare([]byte(req.Password), []byte(keys.ManagementPassword)) != 1 {
		writeError(w, http.StatusConflict, "that isn't the dashboard password (`spinup keys` shows it)")
		return
	}
	for _, q := range s.gate.Waiting(time.Now()) {
		if strings.EqualFold(q.Device, who.device) && q.Capability == req.Capability {
			_, err := s.gate.Answer(time.Now(), q.ID, true, s.b.Facts().Config.AccessPolicy().Mode)
			answer(w, err, "Allowed.")
			return
		}
	}
	answer(w, access.ErrGone, "")
}
