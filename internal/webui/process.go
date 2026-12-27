package webui

import (
	"net/http"
	"strconv"

	"github.com/darkyeg/spinup/internal/sysinfo"
)

type endRequest struct {
	PID   int  `json:"pid"`
	Force bool `json:"force"`
}

func (s *Server) serveEndProcess(w http.ResponseWriter, r *http.Request) {
	var req endRequest
	if !decodeBody(w, r, &req) {
		return
	}
	done := "Asked it to quit."
	if req.Force {
		done = "Ended it."
	}
	answer(w, sysinfo.End(req.PID, req.Force), done)
}

// serveStats lists the busiest programs, or with processes=all every one.
func (s *Server) serveStats(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, s.stats.Stats(r.URL.Query().Get("processes") == "all"))
}

func (s *Server) serveProcess(w http.ResponseWriter, r *http.Request) {
	pid, err := strconv.Atoi(r.URL.Query().Get("pid"))
	if err != nil {
		writeError(w, http.StatusBadRequest, "which process?")
		return
	}
	detail, err := sysinfo.Describe(pid)
	if err != nil {
		writeError(w, http.StatusNotFound, "that program has already ended")
		return
	}
	writeJSON(w, detail)
}
