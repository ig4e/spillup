package main

import (
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestPlainPagesStayWhileHTTPSIsOff(t *testing.T) {
	t.Setenv("HOME", t.TempDir())
	t.Setenv("USERPROFILE", t.TempDir())
	d := &deviceCerts{logger: log.New(io.Discard, "", 0)}
	h := d.towardsHTTPS(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) }))
	r := httptest.NewRequest("GET", "/t3?link=1", nil)
	r.Header.Set("Accept", "text/html")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	if w.Code != http.StatusNoContent {
		t.Fatalf("answered %d", w.Code)
	}
	if _, _, err := d.current(t.Context()); err != errHTTPSOff {
		t.Fatalf("asked for a certificate nobody wanted: %v", err)
	}
}
