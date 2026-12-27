package webui

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/files"
	"github.com/darkyeg/spinup/internal/tailnet"
)

// doorBackend is a machine called desk with a phone and a laptop on its owner's account.
type doorBackend struct {
	fakeBackend
	policy  access.Policy
	refused error
	remote  *Remote
}

func (b *doorBackend) Facts() Facts {
	cfg := config.Defaults()
	cfg.SetAccessPolicy(b.policy)
	return Facts{Installed: true, Config: cfg, Version: "test"}
}

func (b *doorBackend) Keys() (config.Secrets, error) {
	return config.Secrets{APIKey: "k", ManagementPassword: "correct horse"}, nil
}

func (b *doorBackend) SetAccessPolicy(p access.Policy) error { b.policy = p; return nil }

func (b *doorBackend) AskDesktop(context.Context, uint32, string) error { return b.refused }

func (b *doorBackend) Remote(ctx context.Context, name string) (Remote, error) {
	if b.remote == nil {
		return b.fakeBackend.Remote(ctx, name)
	}
	return *b.remote, nil
}

func (*doorBackend) Tailnet(context.Context) (tailnet.Status, error) {
	return tailnet.Status{Running: true, Self: tailnet.Node{Name: "desk", IP: "100.64.0.1", UserID: 1}, Peers: []tailnet.Node{
		{Name: "phone", IP: "100.64.0.2", UserID: 1, OS: "android", Online: true},
		{Name: "laptop", IP: "100.64.0.3", UserID: 1, OS: "linux", Online: true},
		{Name: "stranger", IP: "100.64.0.9", UserID: 2, Online: true},
	}}, nil
}

type doorway struct {
	t       *testing.T
	backend *doorBackend
	server  *Server
}

func newDoorway(t *testing.T, policy access.Policy) doorway {
	b := &doorBackend{policy: policy}
	s := New(b, testToken)
	s.gate = access.NewGate(filepath.Join(t.TempDir(), "access.json"))
	s.share = files.Share{Dir: t.TempDir()}
	return doorway{t, b, s}
}

func (d doorway) call(h http.Handler, method, path, body string, change func(*http.Request)) *httptest.ResponseRecorder {
	d.t.Helper()
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	change(r)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func (d doorway) phone(method, path, body string) *httptest.ResponseRecorder {
	return d.call(d.server.DeviceHandler(), method, path, body, func(r *http.Request) {
		r.Host, r.RemoteAddr = "desk:8320", "100.64.0.2:5000"
	})
}

func (d doorway) here(method, path, body string) *httptest.ResponseRecorder {
	return d.call(d.server.Handler(), method, path, body, func(r *http.Request) {
		r.Host = "localhost:8320"
		signedIn(r)
	})
}

func (d doorway) bridge(device, method, path, body string) *httptest.ResponseRecorder {
	return d.call(d.server.BridgeHandler(), method, BridgePrefix+path, body, func(r *http.Request) {
		r.RemoteAddr = "100.64.0.3:5000"
		if device != "" {
			r.Header.Set(DeviceHeader, device)
		}
	})
}

func refusalIn(t *testing.T, w *httptest.ResponseRecorder) Refusal {
	t.Helper()
	r := RefusalFrom(w.Code, w.Body.Bytes())
	if r == nil {
		t.Fatalf("answered %d %s, want a refusal", w.Code, w.Body)
	}
	return *r
}

func TestEverythingWorksAsBeforeUntilAModeIsChosen(t *testing.T) {
	d := newDoorway(t, nil)
	for _, path := range []string{"/api/files", "/api/overview", "/api/access"} {
		if w := d.phone(http.MethodGet, path, ""); w.Code != http.StatusOK {
			t.Errorf("%s from a phone: %d %s", path, w.Code, w.Body)
		}
	}
	if w := d.phone(http.MethodPost, "/api/restart", "{}"); w.Code != http.StatusOK {
		t.Errorf("a change from a phone: %d", w.Code)
	}
}

func TestAPhoneWaitsUntilTheUserAtTheMachineAllowsIt(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Files: access.Once})
	got := refusalIn(t, d.phone(http.MethodGet, "/api/files", ""))
	if !got.Waiting || got.Machine != "desk" || got.Device != "phone" || got.Capability != access.Files || !got.Password {
		t.Fatalf("refusal = %+v", got)
	}
	var state AccessState
	if err := json.Unmarshal(d.here(http.MethodGet, "/api/access", "").Body.Bytes(), &state); err != nil || len(state.Waiting) != 1 || !state.Editable {
		t.Fatalf("state here = %+v, %v", state, err)
	}
	answer := fmt.Sprintf(`{"id":%q,"allow":true}`, state.Waiting[0].ID)
	if w := d.phone(http.MethodPost, "/api/access/answer", answer); w.Code != http.StatusNotFound {
		t.Fatalf("a phone could answer its own question: %d", w.Code)
	}
	if w := d.bridge("phone", http.MethodPost, "/api/access/answer", answer); w.Code != http.StatusNotFound {
		t.Fatalf("a question could be answered through another machine: %d", w.Code)
	}
	if w := d.here(http.MethodPost, "/api/access/answer", answer); w.Code != http.StatusOK {
		t.Fatalf("answering here: %d %s", w.Code, w.Body)
	}
	if w := d.phone(http.MethodGet, "/api/files", ""); w.Code != http.StatusOK {
		t.Errorf("after the user allowed it: %d", w.Code)
	}
	if got := refusalIn(t, d.bridge("laptop", http.MethodGet, "/api/files", "")); !got.Waiting {
		t.Error("allowing the phone also let the laptop in")
	}
}

func TestADevicesListShowsNobodyElsesQuestions(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Files: access.Once})
	d.bridge("laptop", http.MethodGet, "/api/files", "")
	var state AccessState
	_ = json.Unmarshal(d.phone(http.MethodGet, "/api/access", "").Body.Bytes(), &state)
	if len(state.Waiting) != 0 || state.Editable {
		t.Errorf("a phone sees %+v", state)
	}
}

func TestTheDoorIsChangedOnlyAtTheMachine(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Terminal: access.Off})
	change := `{"modes":{"terminal":"trust"}}`
	if w := d.phone(http.MethodPost, "/api/access", change); w.Code != http.StatusNotFound {
		t.Errorf("a phone changed the door: %d", w.Code)
	}
	if w := d.bridge("laptop", http.MethodPost, "/api/access", change); w.Code != http.StatusNotFound {
		t.Errorf("another machine changed the door: %d", w.Code)
	}
	if w := d.here(http.MethodPost, "/api/access", `{"modes":{"terminal":"sometimes"}}`); w.Code != http.StatusBadRequest {
		t.Errorf("an unknown mode was saved: %d", w.Code)
	}
	if w := d.here(http.MethodPost, "/api/access", change); w.Code != http.StatusOK || d.backend.policy.Mode(access.Terminal) != access.Trust {
		t.Errorf("changing it here: %d, %v", w.Code, d.backend.policy)
	}
}

func TestWhatIsOffIsOffForEveryone(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Files: access.Off})
	if got := refusalIn(t, d.phone(http.MethodGet, "/api/files", "")); got.Waiting {
		t.Error("something that is off asked the user anyway")
	}
	if got := refusalIn(t, d.here(http.MethodGet, "/api/files", "")); got.Waiting {
		t.Error("files are off, but still asked here")
	}
}

func TestTheDashboardPasswordAnswersOnlyAnOpenQuestion(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Files: access.Always, access.Terminal: access.Off})
	unlock := func(capability, password string) int {
		return d.phone(http.MethodPost, "/api/access/unlock", fmt.Sprintf(`{"capability":%q,"password":%q}`, capability, password)).Code
	}
	if got := unlock("files", "correct horse"); got != http.StatusConflict {
		t.Errorf("unlocked before anything was asked: %d", got)
	}
	d.phone(http.MethodGet, "/api/files", "")
	if got := unlock("files", "wrong"); got != http.StatusConflict {
		t.Errorf("a wrong password: %d", got)
	}
	if got := unlock("files", "correct horse"); got != http.StatusOK {
		t.Fatalf("the right password: %d", got)
	}
	if w := d.phone(http.MethodGet, "/api/files", ""); w.Code != http.StatusOK {
		t.Errorf("after unlocking: %d", w.Code)
	}
	d.phone(http.MethodPost, "/api/term", `{"cols":80,"rows":24}`)
	if got := unlock("terminal", "correct horse"); got == http.StatusOK {
		t.Error("the password opened something that is off")
	}
	unlock("files", "guess")
	if got := unlock("files", "guess"); got != http.StatusTooManyRequests {
		t.Errorf("a sixth try within a minute: %d, want 429", got)
	}
}

func TestAMachinesOwnUpkeepIsNeverAsked(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Control: access.Always, access.Dashboard: access.Always})
	if w := d.bridge("", http.MethodPost, "/api/t3/pair", `{"label":"spillup:laptop"}`); w.Code != http.StatusOK {
		t.Errorf("a machine linking T3 by itself: %d %s", w.Code, w.Body)
	}
	if w := d.bridge("", http.MethodGet, "/api/overview", ""); w.Code != http.StatusOK {
		t.Errorf("a machine reading another's state: %d", w.Code)
	}
	if got := refusalIn(t, d.bridge("", http.MethodPost, "/api/restart", `{}`)); got.Device != "laptop" {
		t.Errorf("leaving the device out skipped the question: %+v", got)
	}
	if got := refusalIn(t, d.bridge("phone", http.MethodPost, "/api/t3/pair", `{"label":"phone"}`)); got.Device != "phone" {
		t.Errorf("a phone's call through the laptop was judged as %q", got.Device)
	}
	if got := refusalIn(t, d.bridge("stranger", http.MethodPost, "/api/t3/pair", `{}`)); got.Device != "laptop" {
		t.Errorf("a device that isn't yours was taken at its word: %+v", got)
	}
}

func TestACallToAnotherMachineNamesTheRealDevice(t *testing.T) {
	d := newDoorway(t, nil)
	seen := ""
	other := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { seen = r.Header.Get(DeviceHeader) }))
	defer other.Close()
	base, _ := url.Parse(other.URL)
	d.backend.remote = &Remote{Base: base, Header: http.Header{}}
	d.call(d.server.DeviceHandler(), http.MethodGet, "/api/remote/laptop/files", "", func(r *http.Request) {
		r.Host, r.RemoteAddr = "desk:8320", "100.64.0.2:5000"
		r.Header.Set(DeviceHeader, "desk")
	})
	if seen != "phone" {
		t.Errorf("the laptop was told %q asked, want phone", seen)
	}
	d.here(http.MethodGet, "/api/remote/laptop/files", "")
	if seen != "desk" {
		t.Errorf("the laptop was told %q asked, want desk", seen)
	}
}

func TestAStreamStartsOnlyAfterItsHostSaidYes(t *testing.T) {
	d := newDoorway(t, nil)
	offer := func(host string) int {
		return d.call(d.server.DeviceHandler(), http.MethodPost, "/remote/api/host/stream/webrtc", "v=0\r\na=x-moonlight-host-id:"+host+"\r\nm=video\r\n", func(r *http.Request) {
			r.Host, r.RemoteAddr = "desk:8320", "100.64.0.2:5000"
			r.Header.Set("Origin", "http://desk:8320")
		}).Code
	}
	if got := offer("7"); got != http.StatusForbidden {
		t.Fatalf("a stream nobody asked for: %d, want 403", got)
	}
	d.backend.refused = &Refusal{Machine: "laptop", Capability: access.Desktop, Device: "phone", Waiting: true}
	if got := refusalIn(t, d.phone(http.MethodPost, "/api/remote/open", `{"host_id":7}`)); got.Machine != "laptop" || !got.Waiting {
		t.Errorf("refusal = %+v", got)
	}
	d.backend.refused = nil
	if w := d.phone(http.MethodPost, "/api/remote/open", `{"host_id":7}`); w.Code != http.StatusOK {
		t.Fatal(w.Code)
	}
	if got := offer("7"); got == http.StatusForbidden {
		t.Error("an allowed stream was refused")
	}
	for _, other := range []string{"8", "7\r\na=x-moonlight-host-id:8"} {
		if got := offer(other); got != http.StatusForbidden {
			t.Errorf("a yes for host 7 opened %q: %d", other, got)
		}
	}
}

func TestStreamingThisMachineGoesThroughItsOwnDoor(t *testing.T) {
	d := newDoorway(t, access.Policy{access.Desktop: access.Always})
	d.backend.refused = ErrThisMachine
	if got := refusalIn(t, d.phone(http.MethodPost, "/api/remote/open", `{"host_id":1}`)); got.Machine != "desk" || got.Capability != access.Desktop {
		t.Errorf("refusal = %+v", got)
	}
}

func TestFilesGoBothWaysAndUploadsNeedTheDashboardsOrigin(t *testing.T) {
	d := newDoorway(t, nil)
	upload := func(origin string) *httptest.ResponseRecorder {
		return d.call(d.server.DeviceHandler(), http.MethodPost, "/api/files/upload?path=Downloads&name=note.html", "<script>", func(r *http.Request) {
			r.Host, r.RemoteAddr = "desk:8320", "100.64.0.2:5000"
			r.Header.Set("Content-Type", "text/html")
			r.Header.Set("Origin", origin)
		})
	}
	for _, origin := range []string{"", "https://evil.example"} {
		if w := upload(origin); w.Code != http.StatusForbidden {
			t.Errorf("an upload from origin %q: %d", origin, w.Code)
		}
	}
	if w := upload("http://desk:8320"); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "note.html") {
		t.Fatalf("upload: %d %s", w.Code, w.Body)
	}
	if data, _ := os.ReadFile(filepath.Join(d.server.share.Dir, "Downloads", "note.html")); string(data) != "<script>" {
		t.Errorf("saved %q", data)
	}
	w := d.phone(http.MethodGet, "/api/files/download?path=Downloads/note.html", "")
	if w.Body.String() != "<script>" || w.Header().Get("Content-Type") != "application/octet-stream" || !strings.HasPrefix(w.Header().Get("Content-Disposition"), "attachment") {
		t.Errorf("download: %d %q %v", w.Code, w.Body, w.Header())
	}
	if w := d.phone(http.MethodGet, "/api/files/download?path=../secret", ""); w.Code == http.StatusOK {
		t.Error("downloaded from outside the share")
	}
}

func TestAPanelOnItsWayBackRetriesInsteadOfSendingYouToTheMachineYouAreAt(t *testing.T) {
	for _, c := range []struct {
		err    error
		status int
		want   string
	}{
		{&PanelReturning{Why: "Tailscale status unavailable"}, http.StatusServiceUnavailable, "Bringing CLIProxyAPI back"},
		{&PanelElsewhere{Machine: "laptop"}, http.StatusConflict, "runs on laptop now"},
	} {
		w := httptest.NewRecorder()
		writePanelProblem(w, c.err)
		page := w.Body.String()
		if w.Code != c.status || !strings.Contains(page, c.want) || !strings.Contains(page, `http-equiv="refresh" content="5"`) || strings.Contains(page, "open it there") {
			t.Errorf("%v: %d %s", c.err, w.Code, page)
		}
	}
}
