package wsclient

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"
)

// serve answers one connection's handshake and hands it over.
func serve(t *testing.T, talk func(net.Conn, *bufio.Reader)) string {
	t.Helper()
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { l.Close() })
	go func() {
		c, err := l.Accept()
		if err != nil {
			return
		}
		defer c.Close()
		in := bufio.NewReader(c)
		r, err := http.ReadRequest(in)
		if err != nil {
			return
		}
		sum := sha1.Sum([]byte(r.Header.Get("Sec-WebSocket-Key") + acceptGUID))
		_, _ = io.WriteString(c, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+base64.StdEncoding.EncodeToString(sum[:])+"\r\n\r\n")
		talk(c, in)
	}()
	return "ws://" + l.Addr().String() + "/ws?x=1"
}

func readFrame(in *bufio.Reader) (byte, []byte) {
	head := make([]byte, 2)
	_, _ = io.ReadFull(in, head)
	n := int(head[1] & 0x7f)
	if n == 126 {
		size := make([]byte, 2)
		_, _ = io.ReadFull(in, size)
		n = int(binary.BigEndian.Uint16(size))
	}
	mask, body := make([]byte, 4), make([]byte, n)
	_, _ = io.ReadFull(in, mask)
	_, _ = io.ReadFull(in, body)
	for i := range body {
		body[i] ^= mask[i%4]
	}
	return head[0], body
}

func TestAMessageInPiecesAroundAPingArrivesWhole(t *testing.T) {
	long := strings.Repeat("spillup ", 40)
	pong := make(chan string, 1)
	address := serve(t, func(c net.Conn, in *bufio.Reader) {
		if _, got := readFrame(in); string(got) != long {
			t.Errorf("server read %q", got)
		}
		_, _ = c.Write([]byte{0x01, 3, 'o', 'n', 'e'})
		_, _ = c.Write([]byte{0x89, 2, 'h', 'i'})
		op, body := readFrame(in)
		pong <- string(op) + string(body)
		_, _ = c.Write([]byte{0x80, 3, 't', 'w', 'o'})
	})
	c, err := Dial(t.Context(), address, http.Header{"Authorization": {"Bearer x"}}, 1<<10)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	if err := c.Send([]byte(long)); err != nil {
		t.Fatal(err)
	}
	if got, err := c.Next(); err != nil || string(got) != "onetwo" {
		t.Errorf("message = %q, %v", got, err)
	}
	if got := <-pong; got != "\u008ahi" && !bytes.Equal([]byte(got), append([]byte{0xc2, 0x8a}, "hi"...)) {
		t.Errorf("pong = %q", got)
	}
}

func TestAnOversizedOrSilentServerDoesNotHoldTheCaller(t *testing.T) {
	big := serve(t, func(c net.Conn, _ *bufio.Reader) {
		_, _ = c.Write(append([]byte{0x81, 127}, binary.BigEndian.AppendUint64(nil, 1<<40)...))
		time.Sleep(time.Second)
	})
	c, err := Dial(t.Context(), big, nil, 1<<10)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := c.Next(); err != errTooBig {
		t.Errorf("a terabyte message: %v", err)
	}
	c.Close()
	silent := serve(t, func(net.Conn, *bufio.Reader) { time.Sleep(5 * time.Second) })
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	c, err = Dial(ctx, silent, nil, 1<<10)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	start := time.Now()
	if _, err := c.Next(); err == nil || time.Since(start) > time.Second {
		t.Errorf("a silent server held the caller for %s: %v", time.Since(start), err)
	}
}
