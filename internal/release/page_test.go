package release

import (
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// github serves one release of o/r as GitHub's pages do, with an API that has had enough.
func github(t *testing.T, file, sum string) {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/repos/", func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "rate limit exceeded", http.StatusForbidden)
	})
	mux.HandleFunc("/o/r/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/o/r/releases/tag/v1.2.3", http.StatusFound)
	})
	mux.HandleFunc("/o/r/releases/download/v1.2.3/tool", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprint(w, file) })
	mux.HandleFunc("/o/r/releases/download/v1.2.3/checksums.txt", func(w http.ResponseWriter, _ *http.Request) { fmt.Fprintf(w, "%s  tool\n", sum) })
	srv := httptest.NewServer(mux)
	api, page := apiHost, pageHost
	apiHost, pageHost = srv.URL, srv.URL
	t.Cleanup(func() { srv.Close(); apiHost, pageHost = api, page })
}

func TestAReleaseIsFoundWhenTheAPIHasHadEnough(t *testing.T) {
	github(t, "the tool", fmt.Sprintf("%x", sha256.Sum256([]byte("the tool"))))
	if v, err := LatestVersion(t.Context(), "o/r"); err != nil || v != "1.2.3" {
		t.Fatalf("version %q, %v", v, err)
	}
	rel, err := Latest(t.Context(), "o/r")
	if err != nil || rel.Version != "1.2.3" || !rel.Has("tool") {
		t.Fatalf("release %+v, %v", rel, err)
	}
	if data, err := rel.Fetch(t.Context(), "tool"); err != nil || string(data) != "the tool" {
		t.Fatalf("fetched %q, %v", data, err)
	}
}

func TestAFileThatDoesNotMatchIsRefusedThere(t *testing.T) {
	github(t, "something else", fmt.Sprintf("%x", sha256.Sum256([]byte("the tool"))))
	rel, err := Latest(t.Context(), "o/r")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := rel.Fetch(t.Context(), "tool"); err == nil {
		t.Fatal("took a file that isn't the one released")
	}
}

func TestAProjectWithoutReleases(t *testing.T) {
	github(t, "", "")
	if v, err := LatestVersion(t.Context(), "o/none"); err == nil {
		t.Fatalf("made up version %q", v)
	}
}

func TestASpentHourIsSaidAsSuch(t *testing.T) {
	again := time.Date(2026, 12, 27, 15, 45, 0, 0, time.Local)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("X-RateLimit-Remaining", "0")
		w.Header().Set("X-RateLimit-Reset", fmt.Sprint(again.Unix()))
		w.WriteHeader(http.StatusForbidden)
	}))
	defer server.Close()
	if _, err := get(t.Context(), server.URL, 1); err == nil || !strings.Contains(err.Error(), "until 15:45") {
		t.Fatalf("said %v", err)
	}
}
