package webui

import (
	"errors"
	"net/http"

	"github.com/darkyeg/spinup/internal/access"
)

// ErrThisMachine: the host is the machine serving this dashboard, whose own door decides.
var ErrThisMachine = errors.New("that is this machine")

type ClipboardText struct {
	Text string `json:"text"`
}

func (s *Server) serveRemoteClipboard(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostID uint32 `json:"host_id"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	value, err := s.b.RemoteClipboard(r.Context(), req.HostID, s.deviceOf(r.Context()))
	if errors.Is(err, ErrThisMachine) {
		if refused := s.check(r.Context(), access.Clipboard); refused != nil {
			writeRefusal(w, refused)
			return
		}
		value, err = s.b.OwnClipboard(r.Context())
	}
	writeClipboard(w, value, err)
}

func (s *Server) serveSetRemoteClipboard(w http.ResponseWriter, r *http.Request) {
	var req struct {
		HostID uint32 `json:"host_id"`
		Text   string `json:"text"`
	}
	if !decodeClipboard(w, r, &req) {
		return
	}
	err := s.b.SetRemoteClipboard(r.Context(), req.HostID, s.deviceOf(r.Context()), req.Text)
	if errors.Is(err, ErrThisMachine) {
		if refused := s.check(r.Context(), access.Clipboard); refused != nil {
			writeRefusal(w, refused)
			return
		}
		err = s.b.SetOwnClipboard(r.Context(), req.Text)
	}
	answerOr(w, err, "Copied to the host.")
}

func (s *Server) serveSetHostClipboard(w http.ResponseWriter, r *http.Request) {
	var req ClipboardText
	if !decodeClipboard(w, r, &req) {
		return
	}
	answerOr(w, s.b.SetHostClipboard(r.Context(), r.RemoteAddr, req.Text), "Copied to the host.")
}

func (s *Server) serveHostClipboard(w http.ResponseWriter, r *http.Request) {
	value, err := s.b.HostClipboard(r.Context(), r.RemoteAddr)
	writeClipboard(w, value, err)
}

func writeClipboard(w http.ResponseWriter, value ClipboardText, err error) {
	w.Header().Set("Cache-Control", "no-store")
	if err != nil {
		answerOr(w, err, "")
		return
	}
	writeJSON(w, value)
}
