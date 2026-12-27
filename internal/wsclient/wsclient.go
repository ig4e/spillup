// Package wsclient is the little of RFC 6455 spillup needs to ask a program on this machine one question over a
// WebSocket: text messages, one after another.
package wsclient

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
)

const (
	opContinue = 0x0
	opText     = 0x1
	opClose    = 0x8
	opPing     = 0x9
	opPong     = 0xA

	acceptGUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
)

type Conn struct {
	conn  net.Conn
	in    *bufio.Reader
	limit int
	stop  func() bool
}

// Dial opens a ws:// address; ctx bounds the whole conversation, and limit the size of one message.
func Dial(ctx context.Context, address string, header http.Header, limit int) (*Conn, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "ws" {
		return nil, fmt.Errorf("%q isn't a ws:// address", address)
	}
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp", u.Host)
	if err != nil {
		return nil, err
	}
	stop := context.AfterFunc(ctx, func() { conn.Close() })
	c := &Conn{conn: conn, in: bufio.NewReader(conn), limit: limit, stop: stop}
	if err := c.shake(u, header); err != nil {
		c.Close()
		return nil, err
	}
	return c, nil
}

func (c *Conn) shake(u *url.URL, header http.Header) error {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return err
	}
	key := base64.StdEncoding.EncodeToString(raw)
	req := &http.Request{Method: http.MethodGet, URL: u, Host: u.Host, Proto: "HTTP/1.1", ProtoMajor: 1, ProtoMinor: 1, Header: header.Clone()}
	if req.Header == nil {
		req.Header = http.Header{}
	}
	req.Header.Set("Upgrade", "websocket")
	req.Header.Set("Connection", "Upgrade")
	req.Header.Set("Sec-WebSocket-Key", key)
	req.Header.Set("Sec-WebSocket-Version", "13")
	if err := req.Write(c.conn); err != nil {
		return err
	}
	resp, err := http.ReadResponse(c.in, req)
	if err != nil {
		return err
	}
	sum := sha1.Sum([]byte(key + acceptGUID))
	if resp.StatusCode != http.StatusSwitchingProtocols || resp.Header.Get("Sec-WebSocket-Accept") != base64.StdEncoding.EncodeToString(sum[:]) {
		return fmt.Errorf("refused the WebSocket: %s", resp.Status)
	}
	return nil
}

func (c *Conn) Close() error {
	c.stop()
	return c.conn.Close()
}

func (c *Conn) Send(message []byte) error { return c.write(opText, message) }

// write masks the payload, as a client must.
func (c *Conn) write(op byte, payload []byte) error {
	frame := []byte{0x80 | op}
	switch n := len(payload); {
	case n < 126:
		frame = append(frame, 0x80|byte(n))
	case n <= 0xffff:
		frame = binary.BigEndian.AppendUint16(append(frame, 0x80|126), uint16(n))
	default:
		frame = binary.BigEndian.AppendUint64(append(frame, 0x80|127), uint64(n))
	}
	mask := make([]byte, 4)
	if _, err := rand.Read(mask); err != nil {
		return err
	}
	frame = append(frame, mask...)
	for i, b := range payload {
		frame = append(frame, b^mask[i%4])
	}
	_, err := c.conn.Write(frame)
	return err
}

var errTooBig = errors.New("the WebSocket message is too big")

// Next returns the next whole message, answering pings on the way.
func (c *Conn) Next() ([]byte, error) {
	var message []byte
	for {
		var head [2]byte
		if _, err := io.ReadFull(c.in, head[:]); err != nil {
			return nil, err
		}
		n := uint64(head[1] & 0x7f)
		switch n {
		case 126:
			var size [2]byte
			if _, err := io.ReadFull(c.in, size[:]); err != nil {
				return nil, err
			}
			n = uint64(binary.BigEndian.Uint16(size[:]))
		case 127:
			var size [8]byte
			if _, err := io.ReadFull(c.in, size[:]); err != nil {
				return nil, err
			}
			n = binary.BigEndian.Uint64(size[:])
		}
		if head[1]&0x80 != 0 {
			return nil, errors.New("a server must not mask its messages")
		}
		if n > uint64(c.limit-len(message)) {
			return nil, errTooBig
		}
		payload := make([]byte, n)
		if _, err := io.ReadFull(c.in, payload); err != nil {
			return nil, err
		}
		switch op := head[0] & 0x0f; op {
		case opPing:
			if err := c.write(opPong, payload); err != nil {
				return nil, err
			}
		case opPong:
		case opClose:
			return nil, io.EOF
		case opText, opContinue, 0x2:
			message = append(message, payload...)
			if head[0]&0x80 != 0 {
				return message, nil
			}
		default:
			return nil, fmt.Errorf("unknown WebSocket frame %#x", op)
		}
	}
}
