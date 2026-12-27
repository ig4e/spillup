// Package tlsmux answers HTTP and HTTPS on one port, so an address people saved keeps working when it becomes secure.
package tlsmux

import (
	"bufio"
	"crypto/tls"
	"net"
	"sync"
	"time"
)

const (
	// firstByteWithin is how long a caller may stay silent before its connection is dropped.
	firstByteWithin = 10 * time.Second
	handshakeRecord = 0x16
)

type listener struct {
	net.Listener
	config *tls.Config
	ready  chan net.Conn
	done   chan struct{}
	close  sync.Once
	failed error
}

// Listen tells the two apart by a connection's first byte. A secure one comes out of Accept as a *tls.Conn, which is
// what net/http looks for.
func Listen(l net.Listener, config *tls.Config) net.Listener {
	m := &listener{Listener: l, config: config, ready: make(chan net.Conn), done: make(chan struct{})}
	go m.run()
	return m
}

func (m *listener) run() {
	for {
		conn, err := m.Listener.Accept()
		if err != nil {
			m.failed = err
			m.stop()
			return
		}
		go m.sort(conn)
	}
}

func (m *listener) sort(conn net.Conn) {
	r := bufio.NewReader(conn)
	_ = conn.SetReadDeadline(time.Now().Add(firstByteWithin))
	first, err := r.Peek(1)
	if err != nil {
		conn.Close()
		return
	}
	_ = conn.SetReadDeadline(time.Time{})
	out := net.Conn(peeked{conn, r})
	if first[0] == handshakeRecord {
		out = tls.Server(out, m.config)
	}
	select {
	case m.ready <- out:
	case <-m.done:
		conn.Close()
	}
}

func (m *listener) stop() { m.close.Do(func() { close(m.done) }) }

func (m *listener) Accept() (net.Conn, error) {
	select {
	case conn := <-m.ready:
		return conn, nil
	case <-m.done:
		if m.failed != nil {
			return nil, m.failed
		}
		return nil, net.ErrClosed
	}
}

func (m *listener) Close() error {
	err := m.Listener.Close()
	m.stop()
	return err
}

type peeked struct {
	net.Conn
	r *bufio.Reader
}

func (p peeked) Read(b []byte) (int, error) { return p.r.Read(b) }
