package webui

import (
	"net/http"

	"github.com/darkyeg/spinup/internal/power"
)

var powered = map[power.Action]string{
	power.Lock: "Locked.", power.Sleep: "Going to sleep.", power.Restart: "Restarting.", power.ShutDown: "Shutting down.",
}

func (s *Server) servePower(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action power.Action `json:"action"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	err := power.Check(req.Action)
	if err == nil {
		err = s.b.Power(r.Context(), req.Action)
	}
	answer(w, err, powered[req.Action])
}

// WakeCall asks a machine to call these network cards on its own networks.
type WakeCall struct {
	Cards []string `json:"cards"`
}

const mostCards = 16

func (s *Server) serveWake(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Machine string `json:"machine"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	answer(w, s.b.Wake(r.Context(), s.deviceOf(r.Context()), req.Machine), "Waking "+req.Machine+".")
}

func (s *Server) serveWakeCall(w http.ResponseWriter, r *http.Request) {
	var req WakeCall
	if !decodeBody(w, r, &req) {
		return
	}
	if len(req.Cards) == 0 || len(req.Cards) > mostCards {
		writeError(w, http.StatusBadRequest, "name the network cards to call")
		return
	}
	answer(w, s.b.WakeCall(req.Cards), "Called.")
}
