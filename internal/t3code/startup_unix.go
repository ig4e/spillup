//go:build !windows && !darwin

package t3code

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const (
	linkHandler = "x-scheme-handler/t3code"
	autostarted = "spillup-t3code.desktop"
)

func userDir(env, fallback string) string {
	if dir := os.Getenv(env); dir != "" {
		return dir
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, fallback)
}

// findApp is the desktop entry that opens t3code:// links.
func findApp() string {
	for _, dir := range []string{userDir("XDG_DATA_HOME", ".local/share"), "/usr/local/share", "/usr/share"} {
		entries, _ := filepath.Glob(filepath.Join(dir, "applications", "*.desktop"))
		for _, path := range entries {
			if data, err := os.ReadFile(path); err == nil && strings.Contains(string(data), linkHandler) {
				return path
			}
		}
	}
	return ""
}

func autostartPath() string {
	return filepath.Join(userDir("XDG_CONFIG_HOME", ".config"), "autostart", autostarted)
}

func appAtSignIn() bool {
	_, err := os.Stat(autostartPath())
	return err == nil
}

// setAppAtSignIn starts app at sign-in, or nothing for "". It links to the app's own entry, so it follows its updates.
func setAppAtSignIn(app string) error {
	if err := os.Remove(autostartPath()); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if app == "" {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(autostartPath()), 0o755); err != nil {
		return err
	}
	return os.Symlink(app, autostartPath())
}
