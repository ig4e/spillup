package t3code

import (
	"errors"
	"os"
	"strings"

	"golang.org/x/sys/windows/registry"
)

const (
	runKey   = `Software\Microsoft\Windows\CurrentVersion\Run`
	runValue = "spillup T3 Code"
	linkKey  = `Software\Classes\t3code\shell\open\command`
)

// findApp reads the program that opens t3code:// links: `"C:\…\T3 Code.exe" "%1"`.
func findApp() string {
	k, err := registry.OpenKey(registry.CURRENT_USER, linkKey, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()
	command, _, err := k.GetStringValue("")
	if err != nil {
		return ""
	}
	exe := commandProgram(command)
	if fi, err := os.Stat(exe); err != nil || fi.IsDir() {
		return ""
	}
	return exe
}

func commandProgram(command string) string {
	if rest, ok := strings.CutPrefix(command, `"`); ok {
		exe, _, _ := strings.Cut(rest, `"`)
		return exe
	}
	exe, _, _ := strings.Cut(command, " ")
	return exe
}

func appAtSignIn() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE)
	if err != nil {
		return false
	}
	defer k.Close()
	_, _, err = k.GetStringValue(runValue)
	return err == nil
}

// setAppAtSignIn starts app at sign-in, or nothing for "".
func setAppAtSignIn(app string) error {
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	if app != "" {
		return k.SetStringValue(runValue, `"`+app+`"`)
	}
	if err := k.DeleteValue(runValue); err != nil && !errors.Is(err, registry.ErrNotExist) {
		return err
	}
	return nil
}
