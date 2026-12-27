package tailnet

import (
	"bytes"
	"crypto/x509"
	"encoding/pem"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCertificateComesFromTheDaemon(t *testing.T) {
	lent := httptest.NewTLSServer(nil)
	defer lent.Close()
	key, err := x509.MarshalPKCS8PrivateKey(lent.TLS.Certificates[0].PrivateKey)
	if err != nil {
		t.Fatal(err)
	}
	var pair bytes.Buffer
	_ = pem.Encode(&pair, &pem.Block{Type: "PRIVATE KEY", Bytes: key})
	_ = pem.Encode(&pair, &pem.Block{Type: "CERTIFICATE", Bytes: lent.Certificate().Raw})
	withLocalAPI(t, daemonAnswering(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/localapi/v0/cert/desk.tail1234.ts.net" || r.URL.Query().Get("type") != "pair" {
			t.Errorf("asked for %s", r.URL)
		}
		_, _ = w.Write(pair.Bytes())
	}))
	cert, err := Certificate(t.Context(), "desk.tail1234.ts.net")
	if err != nil || len(cert.Certificate) != 1 {
		t.Fatalf("cert: %v", err)
	}
}

func TestCertificateSaysWhyNot(t *testing.T) {
	withLocalAPI(t, daemonAnswering(t, func(w http.ResponseWriter, _ *http.Request) {
		http.Error(w, "your plan has no certificates", http.StatusInternalServerError)
	}))
	if _, err := Certificate(t.Context(), "desk"); err == nil || !strings.Contains(err.Error(), "your plan has no certificates") {
		t.Fatalf("err = %v", err)
	}
}

func TestSecureNameNeedsHTTPSOnTheTailnet(t *testing.T) {
	st := Status{Self: Node{DNSName: "desk.tail1234.ts.net."}}
	if st.SecureName() != "" {
		t.Error("secure without certificates")
	}
	st.CertDomains = []string{"desk.tail1234.ts.net"}
	if st.SecureName() != "desk.tail1234.ts.net" {
		t.Errorf("name = %q", st.SecureName())
	}
}

func TestOperatorIsRead(t *testing.T) {
	withLocalAPI(t, daemonAnswering(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/localapi/v0/prefs" {
			t.Errorf("asked for %s", r.URL)
		}
		_, _ = w.Write([]byte(`{"OperatorUser":"someone","WantRunning":true}`))
	}))
	if got, err := operatorUser(t.Context()); err != nil || got != "someone" {
		t.Fatalf("operator %q, %v", got, err)
	}
}
