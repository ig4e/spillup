package tlsmux

import (
	"crypto/tls"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestBothAnswerOnOnePort(t *testing.T) {
	lent := httptest.NewTLSServer(nil)
	defer lent.Close()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	mux := Listen(l, &tls.Config{Certificates: lent.TLS.Certificates, NextProtos: []string{"h2", "http/1.1"}})
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.TLS != nil {
			_, _ = io.WriteString(w, "secure "+r.Proto)
			return
		}
		_, _ = io.WriteString(w, "plain")
	})}
	served := make(chan error, 1)
	go func() { served <- srv.Serve(mux) }()

	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, ForceAttemptHTTP2: true}}
	for url, want := range map[string]string{"http://": "plain", "https://": "secure HTTP/2.0"} {
		resp, err := client.Get(url + l.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if string(body) != want {
			t.Errorf("%s answered %q, want %q", url, body, want)
		}
	}
	// A caller that says nothing doesn't hold up the others or the end.
	silent, err := net.Dial("tcp", l.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer silent.Close()
	srv.Close()
	select {
	case err := <-served:
		if err != http.ErrServerClosed {
			t.Errorf("ended with %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("still serving")
	}
}
