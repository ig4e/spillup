package t3code

import (
	"encoding/xml"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const agentLabel = "com.spillup.t3code"

func findApp() string {
	home, _ := os.UserHomeDir()
	for _, dir := range []string{"/Applications", filepath.Join(home, "Applications")} {
		if found, _ := filepath.Glob(filepath.Join(dir, "T3 Code*.app")); len(found) > 0 {
			return found[0]
		}
	}
	return ""
}

func agentPath() string {
	home, _ := os.UserHomeDir()
	return filepath.Join(home, "Library", "LaunchAgents", agentLabel+".plist")
}

func appAtSignIn() bool {
	_, err := os.Stat(agentPath())
	return err == nil
}

// setAppAtSignIn starts app at sign-in, or nothing for "".
func setAppAtSignIn(app string) error {
	if app == "" {
		if err := os.Remove(agentPath()); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	var name strings.Builder
	if err := xml.EscapeText(&name, []byte(app)); err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(agentPath()), 0o755); err != nil {
		return err
	}
	plist := `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>` + agentLabel + `</string>
<key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-a</string><string>` + name.String() + `</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>
`
	return os.WriteFile(agentPath(), []byte(plist), 0o644)
}
