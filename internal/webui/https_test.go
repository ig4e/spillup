package webui

import (
	"crypto/tls"
	"net/http/httptest"
	"testing"
)

func TestOriginFollowsTheScheme(t *testing.T) {
	r := httptest.NewRequest("POST", "/api/restart", nil)
	r.Host = "desk.tail1234.ts.net:8320"
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "https://desk.tail1234.ts.net:8320")
	if sameOrigin(r) {
		t.Error("a secure page spoke for a plain one")
	}
	r.TLS = &tls.ConnectionState{}
	if !sameOrigin(r) {
		t.Error("the secure page's own call was refused")
	}
	r.Header.Set("Origin", "http://desk.tail1234.ts.net:8320")
	if sameOrigin(r) {
		t.Error("a plain page spoke for the secure one")
	}
}
