package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"runtime"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/remoteweb"
	"github.com/darkyeg/spinup/internal/sunshine"
	"github.com/darkyeg/spinup/internal/sysproc"
	"github.com/darkyeg/spinup/internal/tailnet"
	"github.com/darkyeg/spinup/internal/webui"
)

const clipboardLimit = 64 << 10

// remoteHostName is the machine behind a moonlight-web host, or "" for one spillup didn't pair.
func remoteHostName(id uint32) string {
	for machine, known := range loadRemoteHosts() {
		if known == id {
			return machine
		}
	}
	return ""
}

// AskDesktop leaves a host spillup didn't pair to its own Sunshine, and a machine too old to be asked to its pairing.
func (cliBackend) AskDesktop(ctx context.Context, hostID uint32, device string) error {
	name := remoteHostName(hostID)
	if name == "" {
		return nil
	}
	if self, err := selfName(ctx); err == nil && self == name {
		return webui.ErrThisMachine
	}
	var status bridgeError
	err := bridgeAs(ctx, device, name, http.MethodPost, "access/ask", map[string]access.Capability{"capability": access.Desktop}, nil)
	if errors.As(err, &status) && status.code == http.StatusNotFound {
		return nil
	}
	return err
}

func selfName(ctx context.Context) (string, error) {
	st, err := (tailnet.CLI{Bin: tailscaleBin()}).Status(ctx)
	return st.Self.Name, err
}

// streamedMachine is the machine a clipboard call is for, once a stream to it is running.
func streamedMachine(ctx context.Context, hostID uint32) (string, error) {
	name := remoteHostName(hostID)
	if name == "" {
		return "", errors.New("select a machine paired by Spillup")
	}
	h, err := (remoteweb.Client{Port: remotePort()}).Host(ctx, hostID)
	if err != nil {
		return "", err
	}
	if h.Paired != "Paired" || h.State != "Busy" {
		return "", errors.New("start a stream to this machine before using its clipboard")
	}
	self, err := selfName(ctx)
	if err == nil && self == name {
		return "", webui.ErrThisMachine
	}
	return name, err
}

const clipboardWithin = 25 * time.Second

func (cliBackend) RemoteClipboard(ctx context.Context, hostID uint32, device string) (webui.ClipboardText, error) {
	ctx, cancel := context.WithTimeout(ctx, clipboardWithin)
	defer cancel()
	name, err := streamedMachine(ctx, hostID)
	if err != nil {
		return webui.ClipboardText{}, err
	}
	var out webui.ClipboardText
	if err := bridgeAs(ctx, device, name, http.MethodPost, "host/clipboard", struct{}{}, &out); err != nil {
		return webui.ClipboardText{}, err
	}
	if len(out.Text) > clipboardLimit {
		return webui.ClipboardText{}, errClipboardTooBig
	}
	return out, nil
}

func (cliBackend) SetRemoteClipboard(ctx context.Context, hostID uint32, device, text string) error {
	ctx, cancel := context.WithTimeout(ctx, clipboardWithin)
	defer cancel()
	if err := plainText(text); err != nil {
		return err
	}
	name, err := streamedMachine(ctx, hostID)
	if err != nil {
		return err
	}
	return bridgeAs(ctx, device, name, http.MethodPost, "host/clipboard/write", webui.ClipboardText{Text: text}, nil)
}

var clipboardBusy sync.Mutex

// withClipboard keeps one job at the clipboard at a time.
func withClipboard(do func() error) error {
	if !clipboardBusy.TryLock() {
		return errors.New("the host's clipboard is busy; try again in a moment")
	}
	defer clipboardBusy.Unlock()
	return do()
}

func (cliBackend) HostClipboard(ctx context.Context, addr string) (webui.ClipboardText, error) {
	if err := mayUseClipboard(ctx, addr); err != nil {
		return webui.ClipboardText{}, err
	}
	return cliBackend{}.OwnClipboard(ctx)
}

func (cliBackend) SetHostClipboard(ctx context.Context, addr, text string) error {
	if err := mayUseClipboard(ctx, addr); err != nil {
		return err
	}
	return cliBackend{}.SetOwnClipboard(ctx, text)
}

func (cliBackend) OwnClipboard(ctx context.Context) (out webui.ClipboardText, err error) {
	err = withClipboard(func() error {
		out.Text, err = desktopClipboard(ctx)
		return err
	})
	return out, err
}

func (cliBackend) SetOwnClipboard(ctx context.Context, text string) error {
	if err := plainText(text); err != nil {
		return err
	}
	return withClipboard(func() error { return setDesktopClipboard(ctx, text) })
}

// mayUseClipboard admits only the machine that is streaming this one now.
func mayUseClipboard(ctx context.Context, addr string) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	st, err := (tailnet.CLI{Bin: tailscaleBin()}).Status(ctx)
	if err != nil {
		return err
	}
	ip, _, _ := net.SplitHostPort(addr)
	peer, ok := st.PeerByIP(ip)
	if !ok || !st.Running || !st.SameOwner(peer) || !peer.Online || peer.Expired {
		return errors.New("clipboard access requires a device on your Tailscale account")
	}
	data, err := os.ReadFile(sunshineLoginPath())
	if err != nil {
		return errors.New("Sunshine is not configured by Spillup")
	}
	var login sunshine.Login
	if json.Unmarshal(data, &login) != nil || login.Password == "" {
		return errors.New("Sunshine login is unavailable")
	}
	return sunshine.ClipboardPeer(ctx, login, peer.Name)
}

var errClipboardTooBig = errors.New("clipboard text exceeds 64 KiB")

func plainText(text string) error {
	switch {
	case len(text) > clipboardLimit:
		return errClipboardTooBig
	case !utf8.ValidString(text) || strings.IndexByte(text, 0) >= 0:
		return errors.New("only plain text can be copied")
	}
	return nil
}

func writeClipboard(ctx context.Context, text string) error {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-Command", `$ErrorActionPreference='Stop';$r=New-Object IO.StreamReader([Console]::OpenStandardInput(),(New-Object Text.UTF8Encoding($false)));$t=$r.ReadToEnd();if($t){Set-Clipboard -Value $t}else{Set-Clipboard -Value $null}`)
	case "darwin":
		cmd = exec.CommandContext(ctx, "/usr/bin/pbcopy")
		cmd.Env = append(os.Environ(), "LC_CTYPE=UTF-8")
	default:
		if os.Getenv("WAYLAND_DISPLAY") != "" {
			cmd = exec.CommandContext(ctx, "wl-copy", "--type", "text/plain;charset=utf-8")
		} else {
			cmd = exec.CommandContext(ctx, "xclip", "-selection", "clipboard", "-in")
		}
	}
	sysproc.Hide(cmd)
	cmd.WaitDelay = time.Second
	cmd.Stdin = strings.NewReader(text)
	if err := cmd.Run(); err != nil {
		return errors.New("the host desktop session didn't take the text")
	}
	return nil
}

func readClipboard(ctx context.Context) (string, error) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "windows":
		cmd = exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive", "-STA", "-Command", `$ErrorActionPreference='Stop';[Console]::OutputEncoding=New-Object Text.UTF8Encoding($false);[Console]::Write((Get-Clipboard -Raw -Format Text))`)
	case "darwin":
		cmd = exec.CommandContext(ctx, "/usr/bin/pbpaste", "-Prefer", "txt")
	default:
		if os.Getenv("WAYLAND_DISPLAY") != "" {
			cmd = exec.CommandContext(ctx, "wl-paste", "--no-newline", "--type", "text")
		} else {
			cmd = exec.CommandContext(ctx, "xclip", "-selection", "clipboard", "-out", "-target", "UTF8_STRING")
		}
	}
	sysproc.Hide(cmd)
	cmd.WaitDelay = time.Second
	pipe, err := cmd.StdoutPipe()
	if err != nil {
		return "", err
	}
	if err = cmd.Start(); err != nil {
		return "", errors.New("the host clipboard helper could not start")
	}
	data, err := io.ReadAll(io.LimitReader(pipe, clipboardLimit+1))
	if len(data) > clipboardLimit {
		_ = cmd.Process.Kill()
	}
	_ = pipe.Close()
	waitErr := cmd.Wait()
	if len(data) > clipboardLimit {
		return "", errClipboardTooBig
	}
	if err != nil || waitErr != nil {
		return "", errors.New("no text clipboard is available in the host desktop session")
	}
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return "", errors.New("the host clipboard does not contain plain text")
	}
	return string(data), nil
}
