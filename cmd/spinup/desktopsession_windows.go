package main

import (
	"bufio"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/sysproc"
	"golang.org/x/sys/windows"
)

// desktopSessionCmd is spinup started in the signed-in desktop by the service, to do one desktopJob for it.
type desktopSessionCmd struct {
	Port  uint16 `arg:""`
	Token string `arg:""`
}

const connectWithin = 6 * time.Second

func (c desktopSessionCmd) Run() error {
	token, err := hex.DecodeString(c.Token)
	if err != nil || len(token) != 24 || c.Port == 0 {
		return errors.New("invalid desktop session")
	}
	ctx, cancel := context.WithTimeout(context.Background(), connectWithin)
	defer cancel()
	conn, err := (&net.Dialer{}).DialContext(ctx, "tcp4", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(c.Port))))
	if err != nil {
		return err
	}
	defer conn.Close()
	end, _ := ctx.Deadline()
	_ = conn.SetDeadline(end)
	if _, err = io.WriteString(conn, c.Token); err != nil {
		return err
	}
	answer := make([]byte, len(c.Token))
	if _, err := io.ReadFull(conn, answer); err != nil || subtle.ConstantTimeCompare(answer, []byte(c.Token)) != 1 {
		return errors.New("desktop session expired")
	}
	var job desktopJob
	if err := json.NewDecoder(io.LimitReader(conn, desktopMessageLimit)).Decode(&job); err != nil {
		return err
	}
	work, stop := context.WithTimeout(context.Background(), job.within())
	defer stop()
	_ = conn.SetDeadline(time.Now().Add(job.within()))
	// The requester sends nothing more. Closing its socket cancels the job, and with it an open question.
	go func() {
		var unused [1]byte
		_, _ = conn.Read(unused[:])
		stop()
	}()
	reply, err := job.run(work)
	reply.Failed = err != nil
	return json.NewEncoder(conn).Encode(reply)
}

// desktopMessageLimit fits the largest clipboard with every byte escaped.
const desktopMessageLimit = 6*clipboardLimit + 1024

// askYesNo shows a message box on top of everything. The box has no way to be closed from here, so when ctx ends
// it goes with the helper process, which has nothing else to do.
func askYesNo(ctx context.Context, question string) (bool, error) {
	text, err := windows.UTF16PtrFromString(question)
	if err != nil {
		return false, err
	}
	title, _ := windows.UTF16PtrFromString("spillup")
	const yes = 6
	style := uint32(windows.MB_YESNO | windows.MB_ICONWARNING | windows.MB_DEFBUTTON2 | windows.MB_SYSTEMMODAL | windows.MB_SETFOREGROUND)
	answered := make(chan bool, 1)
	go func() {
		choice, _ := windows.MessageBox(0, text, title, style)
		answered <- choice == yes
	}()
	select {
	case ok := <-answered:
		return ok, nil
	case <-ctx.Done():
		return false, ctx.Err()
	}
}

// startWithin is how long the task scheduler may take to start the helper.
const startWithin = 10 * time.Second

// inDesktop does the job here when this process is in the signed-in desktop, and otherwise through a helper there.
// A question always gets a helper, so that ending it can close its box.
func inDesktop(ctx context.Context, job desktopJob) (desktopReply, error) {
	ctx, cancel := context.WithTimeout(ctx, startWithin+job.within())
	defer cancel()
	var session uint32
	if job.Question == "" && windows.ProcessIdToSessionId(uint32(os.Getpid()), &session) == nil && session != 0 {
		return job.run(ctx)
	}
	listener, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		return desktopReply{}, err
	}
	defer listener.Close()
	stopAccept := context.AfterFunc(ctx, func() { _ = listener.Close() })
	defer stopAccept()
	var random [24]byte
	if _, err := rand.Read(random[:]); err != nil {
		return desktopReply{}, err
	}
	token := hex.EncodeToString(random[:])
	task := "spillup-desktop-" + token[:16]
	exe, err := os.Executable()
	if err != nil {
		return desktopReply{}, err
	}
	run := func(c context.Context, args ...string) error {
		cmd := exec.CommandContext(c, "schtasks.exe", args...)
		cmd.WaitDelay = time.Second
		sysproc.Hide(cmd)
		return cmd.Run()
	}
	command := fmt.Sprintf(`"%s" desktop-session %d %s`, exe, listener.Addr().(*net.TCPAddr).Port, token)
	defer func() {
		c, stop := context.WithTimeout(context.Background(), 3*time.Second)
		defer stop()
		_ = run(c, "/Delete", "/TN", task, "/F")
	}()
	if err := run(ctx, "/Create", "/TN", task, "/TR", command, "/SC", "ONCE", "/ST", "00:00", "/IT"); err != nil {
		return desktopReply{}, errors.New("Windows could not reach the signed-in desktop")
	}
	if err := run(ctx, "/Run", "/TN", task); err != nil {
		return desktopReply{}, errors.New("Windows could not start the desktop helper")
	}
	for ctx.Err() == nil {
		conn, err := listener.Accept()
		if err != nil {
			break
		}
		reply, authenticated, err := giveJob(ctx, conn, token, job)
		if authenticated {
			return reply, err
		}
	}
	return desktopReply{}, errors.New("the signed-in Windows desktop did not answer")
}

// giveJob proves itself to a helper that knows the token, then hands it the job and waits for the reply.
func giveJob(ctx context.Context, conn net.Conn, token string, job desktopJob) (desktopReply, bool, error) {
	defer conn.Close()
	stop := context.AfterFunc(ctx, func() { _ = conn.Close() })
	defer stop()
	_ = conn.SetReadDeadline(time.Now().Add(time.Second))
	proof := make([]byte, len(token))
	if _, err := io.ReadFull(conn, proof); err != nil || subtle.ConstantTimeCompare(proof, []byte(token)) != 1 {
		return desktopReply{}, false, nil
	}
	end, _ := ctx.Deadline()
	_ = conn.SetDeadline(end)
	if _, err := io.WriteString(conn, token); err != nil {
		return desktopReply{}, true, err
	}
	if err := json.NewEncoder(conn).Encode(job); err != nil {
		return desktopReply{}, true, err
	}
	var reply desktopReply
	err := json.NewDecoder(bufio.NewReader(io.LimitReader(conn, desktopMessageLimit))).Decode(&reply)
	if err != nil || reply.Failed || len(reply.Text) > clipboardLimit || strings.IndexByte(reply.Text, 0) >= 0 {
		return desktopReply{}, true, errors.New("the signed-in Windows desktop couldn't do that")
	}
	return reply, true, nil
}
