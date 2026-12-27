package webui

import (
	"net/http"
	"strconv"
	"time"
)

const (
	usageDays    = 30
	maxUsageDays = 120
)

func daysAsked(r *http.Request) int {
	days, err := strconv.Atoi(r.URL.Query().Get("days"))
	if err != nil || days < 1 {
		days = usageDays
	}
	return min(days, maxUsageDays)
}

// serveT3Usage passes on T3 Code's own count of models and tokens, by the asking browser's days.
func (s *Server) serveT3Usage(w http.ResponseWriter, r *http.Request) {
	zone, err := time.LoadLocation(r.URL.Query().Get("zone"))
	if err != nil {
		zone = time.UTC
	}
	now := time.Now().In(zone)
	used, err := s.b.T3Usage(r.Context(), now.AddDate(0, 0, 1-daysAsked(r)), now, zone.String())
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, err.Error())
		return
	}
	writeJSON(w, used)
}

func (s *Server) serveToolUse(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, s.b.ToolUse(r.Context(), daysAsked(r)))
}
