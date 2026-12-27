package tailnet

import (
	"context"
	"encoding/json"
	"os"
	"os/user"
	"runtime"
)

// MayManage reports whether Tailscale takes orders from this user, as a certificate needs. Only Linux asks for it to
// be granted; when Tailscale doesn't say, nothing is wrong yet.
func MayManage(ctx context.Context) bool {
	if runtime.GOOS != "linux" || os.Geteuid() == 0 {
		return true
	}
	me, err := user.Current()
	if err != nil {
		return true
	}
	operator, err := operatorUser(ctx)
	return err != nil || operator == me.Username
}

func operatorUser(ctx context.Context) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, localWithin)
	defer cancel()
	resp, err := askDaemon(ctx, "/localapi/v0/prefs")
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	var prefs struct{ OperatorUser string }
	err = json.NewDecoder(resp.Body).Decode(&prefs)
	return prefs.OperatorUser, err
}
