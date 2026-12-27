package main

import (
	"context"
	"crypto/tls"
	"errors"
	"log"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/tailnet"
	"github.com/darkyeg/spinup/internal/webui"
)

// certAgainEvery is how often Tailscale is asked for the certificate again: it hands out a renewed one weeks ahead.
const certAgainEvery = 6 * time.Hour

// certRetryEvery spares a daemon that just refused.
const certRetryEvery = time.Minute

var errHTTPSOff = errors.New("HTTPS is off for your devices")

// deviceCerts keeps the certificate your devices' dashboard is served with, while you have it on.
type deviceCerts struct {
	logger *log.Logger
	mu     sync.Mutex
	cert   *tls.Certificate
	name   string
	asked  time.Time
}

func (d *deviceCerts) config() *tls.Config {
	return &tls.Config{
		MinVersion: tls.VersionTLS12,
		NextProtos: []string{"h2", "http/1.1"},
		GetCertificate: func(hello *tls.ClientHelloInfo) (*tls.Certificate, error) {
			cert, _, err := d.current(hello.Context())
			return cert, err
		},
	}
}

// current is the certificate and the name it's for. An old one serves on while a new one can't be had.
func (d *deviceCerts) current(ctx context.Context) (*tls.Certificate, string, error) {
	if cfg, err := config.Load(); err != nil || !cfg.DeviceHTTPS {
		return nil, "", errHTTPSOff
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	wait := certAgainEvery
	if d.cert == nil {
		wait = certRetryEvery
	}
	if !d.asked.IsZero() && time.Since(d.asked) < wait {
		if d.cert == nil {
			return nil, "", errors.New("no certificate yet")
		}
		return d.cert, d.name, nil
	}
	d.asked = time.Now()
	cert, name, err := ownCertificate(ctx)
	if err != nil {
		d.logger.Printf("HTTPS for your devices: %v", err)
		if d.cert == nil {
			return nil, "", err
		}
		return d.cert, d.name, nil
	}
	d.cert, d.name = &cert, name
	return d.cert, d.name, nil
}

func ownCertificate(ctx context.Context) (tls.Certificate, string, error) {
	st, err := cliBackend{}.Tailnet(ctx)
	if err != nil {
		return tls.Certificate{}, "", err
	}
	name := st.SecureName()
	if name == "" {
		return tls.Certificate{}, "", errors.New("turn on HTTPS certificates in Tailscale's admin console first, under DNS")
	}
	cert, err := tailnet.Certificate(ctx, name)
	return cert, name, err
}

// towardsHTTPS sends a page opened at the plain address on to the secure one. Other calls stay where they came, so a
// dashboard that is already open goes on working.
func (d *deviceCerts) towardsHTTPS(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		page := r.Method == http.MethodGet && strings.Contains(r.Header.Get("Accept"), "text/html")
		if r.TLS == nil && page {
			if _, name, err := d.current(r.Context()); err == nil {
				cfg, _ := config.Load()
				http.Redirect(w, r, webui.SecureURL(name, cfg.UIPort)+r.URL.RequestURI(), http.StatusTemporaryRedirect)
				return
			}
		}
		h.ServeHTTP(w, r)
	})
}

// SetDeviceHTTPS has Tailscale make the certificate before it says yes, so the address it shows works.
func (cliBackend) SetDeviceHTTPS(ctx context.Context, on bool) error {
	if on {
		if _, _, err := ownCertificate(ctx); err != nil {
			return err
		}
	}
	cfg, err := config.Load()
	if err != nil {
		return errNotInstalled
	}
	cfg.DeviceHTTPS = on
	return config.Save(cfg)
}
