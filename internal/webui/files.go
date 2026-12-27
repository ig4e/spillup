package webui

import (
	"errors"
	"io/fs"
	"mime"
	"net/http"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/files"
)

const uploadRoute = "files/upload"

// isUpload is a file on its way in: its body is the file itself, not JSON, so it must carry the dashboard's Origin.
func isUpload(path string) bool {
	return path == "/api/"+uploadRoute || strings.HasPrefix(path, "/api/remote/") && strings.HasSuffix(path, "/"+uploadRoute)
}

// isTransfer runs for as long as the file takes.
func isTransfer(route string) bool { return route == uploadRoute || route == "files/download" }

func (s *Server) fileRoutes(mux *http.ServeMux, from reach, route func(string, string, http.HandlerFunc)) {
	route(http.MethodGet, "files", s.serveFiles)
	route(http.MethodGet, "files/download", s.serveDownload)
	upload := s.asks(from, access.Files, trackAction(from, uploadRoute, s.serveUpload))
	if from == browser {
		upload = s.needsSession(upload)
	}
	mux.HandleFunc("POST /api/"+uploadRoute, upload)
}

func (s *Server) serveFiles(w http.ResponseWriter, r *http.Request) {
	list, err := s.share.List(r.URL.Query().Get("path"))
	if err != nil {
		writeFileError(w, err)
		return
	}
	writeJSON(w, list)
}

func (s *Server) serveDownload(w http.ResponseWriter, r *http.Request) {
	f, info, err := s.share.Open(r.URL.Query().Get("path"))
	if err != nil {
		writeFileError(w, err)
		return
	}
	defer f.Close()
	// Always a download: a page or script from the disk must never run as the dashboard.
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": info.Name()}))
	w.Header().Set("Cache-Control", "no-store")
	http.ServeContent(w, r, "", info.ModTime(), f)
}

// uploadIdle ends a transfer that stopped moving, so a phone that went away doesn't hold it open.
const uploadIdle = 2 * time.Minute

type patientBody struct {
	r *http.Request
	c *http.ResponseController
}

func (b patientBody) Read(p []byte) (int, error) {
	_ = b.c.SetReadDeadline(time.Now().Add(uploadIdle))
	return b.r.Body.Read(p)
}

func (s *Server) serveUpload(w http.ResponseWriter, r *http.Request) {
	controller := http.NewResponseController(w)
	defer controller.SetReadDeadline(time.Time{})
	q := r.URL.Query()
	saved, err := s.share.Save(q.Get("path"), q.Get("name"), patientBody{r, controller})
	if err != nil {
		writeFileError(w, err)
		return
	}
	writeJSON(w, struct {
		Name string `json:"name"`
	}{saved})
}

func writeFileError(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, files.ErrBadName):
		writeError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, files.ErrPrivate):
		writeError(w, http.StatusConflict, err.Error())
	case errors.Is(err, fs.ErrNotExist):
		writeError(w, http.StatusNotFound, "that file or folder isn't there any more")
	case errors.Is(err, fs.ErrPermission):
		writeError(w, http.StatusConflict, "this machine doesn't let spillup read or write there")
	default:
		writeError(w, http.StatusConflict, err.Error())
	}
}
