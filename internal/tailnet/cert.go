package tailnet

import (
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strings"
	"time"
)

// certWithin is generous: the first certificate is made while the caller waits.
const certWithin = 90 * time.Second

const certLimit = 1 << 20

// SecureName is the name this machine can have a certificate for, or "" while HTTPS is off for the tailnet.
func (s Status) SecureName() string {
	name := strings.TrimSuffix(s.Self.DNSName, ".")
	if name == "" || !slices.Contains(s.CertDomains, name) {
		return ""
	}
	return name
}

// Certificate asks Tailscale for this machine's own, which it makes, keeps and renews. A machine's name goes into
// public certificate logs with it, so nothing asks before the user chose to.
func Certificate(ctx context.Context, name string) (tls.Certificate, error) {
	ctx, cancel := context.WithTimeout(ctx, certWithin)
	defer cancel()
	resp, err := askDaemon(ctx, "/localapi/v0/cert/"+name+"?type=pair")
	if err != nil {
		return tls.Certificate{}, err
	}
	defer resp.Body.Close()
	data, err := io.ReadAll(io.LimitReader(resp.Body, certLimit))
	if err != nil {
		return tls.Certificate{}, err
	}
	switch resp.StatusCode {
	case http.StatusOK:
		return tls.X509KeyPair(data, data)
	case http.StatusForbidden:
		return tls.Certificate{}, errors.New("Tailscale lets only its operator have certificates here: run `sudo tailscale set --operator=$USER` once")
	}
	return tls.Certificate{}, fmt.Errorf("Tailscale made no certificate: %s", strings.TrimSpace(string(data)))
}
