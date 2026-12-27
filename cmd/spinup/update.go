package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/atomicfile"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/filelock"
	"github.com/darkyeg/spinup/internal/host"
	"github.com/darkyeg/spinup/internal/proxy"
	"github.com/darkyeg/spinup/internal/release"
	"github.com/darkyeg/spinup/internal/tailnet"
)

type updateCmd struct {
	Auto    bool `help:"An update the service starts by itself: leaves alone what would interrupt you, such as T3 Code's running agents." hidden:""`
	LeaveT3 bool `name:"leave-t3" help:"Leave T3 Code as it is, and the agents running in it." hidden:""`
	System  bool `help:"Update the system's own packages too (Tailscale, Sunshine, Moonlight on Linux): a full pacman -Syu on Arch, which supports no other way."`
}

func (updateCmd) Help() string {
	return `Updates everything spillup set up: spinup itself and CLIProxyAPI (checksum-verified from their
GitHub releases), your skills and plugins, T3 Code, the remote desktop client, and Tailscale, Sunshine
and Moonlight where their installer allows it. On Arch, those three come with the system: --system runs
a full system update. The accounts stay where they are.`
}

func (c updateCmd) Run() error {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
	defer cancel()
	lockCtx, stop := context.WithTimeout(ctx, time.Second)
	lock, err := filelock.Acquire(lockCtx, filepath.Join(config.StateDir(), "update.lock"))
	stop()
	if errors.Is(err, context.DeadlineExceeded) {
		return errors.New("another spillup update is already running")
	}
	if err != nil {
		return err
	}
	defer lock.Close()
	if c.Auto {
		cfg, err := config.Load()
		if err != nil {
			return err
		}
		if err := autoUpdateReady(cfg); err != nil {
			return err
		}
	}
	removeReplacedBinary()
	tell := tellUpdate()
	ctx = release.WithProgress(ctx, tell.part)
	var failed, why []string
	miss := func(name string, err error) {
		failed, why = append(failed, name), append(why, name+": "+err.Error())
	}
	tell.at(1, 0, "Looking for a newer spillup")
	newer, err := updateSelf(ctx, func(v string) { tell.at(1, 0, "Downloading spillup "+v) })
	switch {
	case err != nil:
		step("Couldn't update spinup: %v", err)
		miss("spillup", err)
	case newer != "":
		tell.leave()
		lock.Close()
		return runUpdated(ctx, newer, c.args()...)
	}
	parts := []struct {
		name string
		run  func(context.Context) error
	}{
		{"accounts service", refreshService},
		{"terminal copy", func(context.Context) error { refreshLauncherCopy(); return nil }},
		{"CLIProxyAPI", updateProxy},
		{"skills", func(ctx context.Context) error { return syncSkills(ctx, repoData()) }},
		{"packages", syncPackages},
		{"Tailscale", updateTailscale},
		{"T3 Code", func(ctx context.Context) error { return updateT3(ctx, c.Auto || c.LeaveT3) }},
		{"remote desktop", func(ctx context.Context) error { return updateRemote(ctx, c.Auto) }},
		{"system packages", func(ctx context.Context) error { return updateSystem(ctx, c.System) }},
	}
	for i, part := range parts {
		if err := ctx.Err(); err != nil {
			tell.end(append(why, err.Error()))
			return err
		}
		tell.at(i+2, len(parts)+1, "Updating "+part.name)
		fmt.Printf("\n[%d/%d] Update %s\n", i+1, len(parts), part.name)
		partCtx, stop := context.WithTimeout(ctx, 45*time.Minute)
		err := part.run(partCtx)
		if partCtx.Err() != nil {
			err = partCtx.Err()
		}
		stop()
		if err != nil {
			step("%s: %v", part.name, err)
			miss(part.name, err)
		}
	}
	tell.end(why)
	if len(failed) > 0 {
		return fmt.Errorf("not updated: %s", strings.Join(failed, ", "))
	}
	return nil
}

// updateSelf replaces this binary with the latest release and returns its path, or "" when already current.
func updateSelf(ctx context.Context, found func(version string)) (string, error) {
	if version == "dev" {
		step("spinup was built from source; update it with git pull and go install ./cmd/spinup")
		return "", nil
	}
	rel, err := release.Latest(ctx, releases)
	if err != nil {
		return "", err
	}
	if !release.Newer(rel.Version, version) {
		step("spinup %s is the latest", version)
		return "", nil
	}
	found(rel.Version)
	data, err := rel.Fetch(ctx, releaseAsset())
	if err != nil {
		return "", err
	}
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	if err := replaceRunningBinary(exe, data); err != nil {
		return "", err
	}
	step("spinup %s -> %s", version, rel.Version)
	return exe, nil
}

func releaseAsset() string {
	name := fmt.Sprintf("spinup_%s_%s", runtime.GOOS, runtime.GOARCH)
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return name
}

// replaceRunningBinary renames the running binary aside, which Windows allows, and puts the new one in its place.
func replaceRunningBinary(exe string, data []byte) error {
	stage, err := os.CreateTemp(filepath.Dir(exe), ".spinup-update-*")
	if err != nil {
		return err
	}
	defer os.Remove(stage.Name())
	if _, err = stage.Write(data); err == nil {
		err = stage.Chmod(0755)
	}
	if err == nil {
		err = stage.Sync()
	}
	if closeErr := stage.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return atomicfile.ReplaceProgram(stage.Name(), exe)
}

func removeReplacedBinary() {
	if exe, err := os.Executable(); err == nil {
		atomicfile.RemoveOldPrograms(exe)
	}
}

func (c updateCmd) args() []string {
	var args []string
	if c.Auto {
		args = append(args, "--auto")
	}
	if c.LeaveT3 {
		args = append(args, "--leave-t3")
	}
	if c.System {
		args = append(args, "--system")
	}
	return args
}

// runUpdated finishes the update with the new binary, so the rest runs the new code.
func runUpdated(ctx context.Context, exe string, args ...string) error {
	cmd := exec.CommandContext(ctx, exe, append([]string{"update"}, args...)...)
	cmd.WaitDelay = 5 * time.Second
	cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
	err := cmd.Run()
	if exit := (*exec.ExitError)(nil); errors.As(err, &exit) {
		return childExit{code: exit.ExitCode()}
	}
	return err
}

// childExit means the updated spinup ran and already printed why it failed.
type childExit struct{ code int }

func (e childExit) Error() string {
	return fmt.Sprintf("the updated spinup exited with code %d", e.code)
}

// refreshService puts the accounts service on this binary. It goes by the version the running service
// reports, not the file it started from: an update the service ran replaced that file while the old
// code kept running, and comparing files then says there is nothing to do.
func refreshService(ctx context.Context) error {
	cfg, err := config.Load()
	if errors.Is(err, config.ErrNotInstalled) {
		return nil
	}
	if err != nil {
		return err
	}
	self, err := os.Executable()
	if err != nil {
		return err
	}
	running := serviceVersion(cfg)
	if sameContent(self, installedBinary()) && (running == "" || running == version) {
		return nil
	}
	if interactive() {
		step("Restarting the accounts service on spinup %s", version)
		return installService(ctx, serviceRequest{repo: repoData()})
	}
	if !sameFile(self, installedBinary()) {
		data, err := os.ReadFile(self)
		if err != nil {
			return err
		}
		if err := replaceRunningBinary(installedBinary(), data); err != nil {
			return err
		}
	}
	step("Restarting the accounts service on spinup %s (it ran %s)", version, orNone(running, "nothing"))
	return restartServiceNow(cfg)
}

// refreshLauncherCopy keeps the spinup you run in a terminal in step when the service updated itself.
func refreshLauncherCopy() {
	self, err := os.Executable()
	if err != nil || !sameFile(self, installedBinary()) {
		return
	}
	refreshLauncherFrom(self)
}

func refreshLauncherFrom(self string) {
	name := "spinup"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	launcher := filepath.Join(host.Home(), ".local", "bin", name)
	if _, err := os.Stat(launcher); err != nil || sameContent(self, launcher) {
		return
	}
	if data, err := os.ReadFile(self); err == nil && replaceRunningBinary(launcher, data) == nil {
		step("Updated the spinup in %s too", filepath.Dir(launcher))
	}
}

func updateProxy(ctx context.Context) error {
	cfg, err := config.Load()
	if err != nil || !cfg.Hold.CanHold() {
		return nil
	}
	rel, err := release.Latest(ctx, proxy.Project)
	if err != nil {
		return err
	}
	current := proxy.InstalledVersion(cfg)
	if rel.Version == current {
		step("CLIProxyAPI %s is the latest", current)
		return nil
	}
	if err := proxy.Install(ctx, cfg, rel); err != nil {
		return err
	}
	step("CLIProxyAPI %s -> %s", orNone(current, "unknown"), rel.Version)
	service, err := keyedLocalService()
	if err != nil {
		return err
	}
	return service.restartProxy()
}

func sameContent(a, b string) bool {
	ha, errA := fileHash(a)
	hb, errB := fileHash(b)
	return errA == nil && errB == nil && bytes.Equal(ha, hb)
}

func fileHash(path string) ([]byte, error) {
	f, err := os.Open(filepath.Clean(path))
	if err != nil {
		return nil, err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return nil, err
	}
	return h.Sum(nil), nil
}

// updateTailscale updates Tailscale where it can do so without a question: an update the dashboard or the
// service started has no terminal for sudo's password, and Tailscale keeps working until the next one run
// in a terminal, or until the system's package manager updates it.
func updateTailscale(ctx context.Context) error {
	if systemManaged() {
		step("Tailscale: updates with the system's packages")
		return nil
	}
	if runtime.GOOS != "windows" && !interactive() && os.Getenv("SUDO_ASKPASS") == "" && exec.Command("sudo", "-n", "true").Run() != nil {
		step("Tailscale: left as it is (updating it needs your password)")
		return nil
	}
	return tailnet.Update(ctx)
}
