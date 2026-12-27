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
