package webui

import (
	"net"
	"net/http"
	"strconv"
)

// SecureURL is where your devices open the dashboard over HTTPS; a certificate is for a name, never an address.
func SecureURL(name string, port int) string {
	return "https://" + net.JoinHostPort(name, strconv.Itoa(port))
}

func (s *Server) serveDeviceHTTPS(w http.ResponseWriter, r *http.Request) {
	var req struct {
		On bool `json:"on"`
	}
	if !decodeBody(w, r, &req) {
		return
	}
	done := "Your devices use HTTPS now."
	if !req.On {
		done = "HTTPS is off."
	}
	answer(w, s.b.SetDeviceHTTPS(r.Context(), req.On), done)
}
