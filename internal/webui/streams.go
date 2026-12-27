package webui

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/remoteweb"
)

const (
	// openLasts covers negotiating a stream directly, then through the relay.
	openLasts  = 90 * time.Second
	offerLimit = 256 << 10
)

type opening struct {
	device string
	host   uint32
}

// streams are the hosts each device was just allowed to open; the stream itself starts with a separate call.
type streams struct {
	mu   sync.Mutex
	open map[opening]time.Time
}

func (s *streams) allow(now time.Time, o opening) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.open == nil {
		s.open = map[opening]time.Time{}
	}
	for k, until := range s.open {
		if !until.After(now) {
			delete(s.open, k)
		}
	}
	s.open[o] = now.Add(openLasts)
}

func (s *streams) allowed(now time.Time, o opening) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.open[o].After(now)
}

// any is for the relay, which names its host only after the socket opens.
func (s *streams) any(now time.Time, device string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, until := range s.open {
		if k.device == device && until.After(now) {
			return true
		}
	}
	return false
}

// serveRemoteOpen asks the machine to be streamed whether this device may, before the player connects.
func (s *Server) serveRemoteOpen(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostID uint32 `json:"host_id"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	device := s.deviceOf(r.Context())
	err := s.b.AskDesktop(r.Context(), req.HostID, device)
	if errors.Is(err, ErrThisMachine) {
		if refused := s.check(r.Context(), access.Desktop); refused != nil {
			writeRefusal(w, refused)
			return
		}
		err = nil
	}
	if err == nil {
		s.streams.allow(time.Now(), opening{device, req.HostID})
	}
	answerOr(w, err, "Allowed.")
}

var offeredHost = regexp.MustCompile(`(?m)^a=x-moonlight-host-id:(\d+)\r?$`)

// mayStream reports whether the call may go to moonlight-web: starting a stream needs a fresh yes from its host.
func (s *Server) mayStream(r *http.Request) (bool, error) {
	device := s.deviceOf(r.Context())
	path := strings.TrimPrefix(r.URL.Path, remoteweb.Prefix)
	switch {
	case path == "/api/host/stream/web_socket":
		return s.streams.any(time.Now(), device), nil
	case r.Method != http.MethodPost || path != "/api/host/stream/webrtc":
		return true, nil
	}
	offer, err := io.ReadAll(io.LimitReader(r.Body, offerLimit))
	if err != nil {
		return false, err
	}
	r.Body = io.NopCloser(io.MultiReader(bytes.NewReader(offer), r.Body))
	hosts := offeredHost.FindAllSubmatch(offer, 2)
	if len(hosts) != 1 {
		return false, nil
	}
	id, err := strconv.ParseUint(string(hosts[0][1]), 10, 32)
	return err == nil && s.streams.allowed(time.Now(), opening{device, uint32(id)}), nil
}
