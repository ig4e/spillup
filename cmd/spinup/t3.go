package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/api"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/history"
	"github.com/darkyeg/spinup/internal/t3code"
	"github.com/darkyeg/spinup/internal/tailnet"
	"github.com/darkyeg/spinup/internal/webui"
)

// t3SyncEvery is how often each machine checks for T3 Code peers.
const t3SyncEvery = 5 * time.Minute

func (cliBackend) T3State(ctx context.Context) webui.T3State {
	t3, err := t3code.Find()
	if err != nil {
		return webui.T3State{App: t3code.AppPresent(t3.Home)}
	}
	linked, err := t3.Linked(ctx)
	st := webui.T3State{Installed: true, App: true, Port: t3.Port(), EnvironmentID: t3.EnvironmentID(), Linked: linked, LinkingOn: t3.LinkingOn(), NetworkAccess: t3.NetworkAccess(), AwaitsRestart: t3.AwaitsRestart(selfTailnetIP(ctx)), HasApp: t3code.HasApp(), Startup: t3.StartsWith(ctx)}
	if err != nil {
		st.Problem = err.Error()
	}
	if ts, err := (tailnet.CLI{Bin: tailscaleBin()}).Status(ctx); err == nil && ts.Running {
		st.Address = t3TailnetURL(ts, ts.Self, st.Port)
	}
	return st
}

func (cliBackend) T3Phones(ctx context.Context) ([]t3code.Phone, error) {
	t3, err := t3code.Find()
	if err != nil {
		return nil, err
	}
	return t3.Phones(ctx, tailnet.CLI{Bin: tailscaleBin()})
}

func (cliBackend) T3Pair(ctx context.Context, label string, lasts time.Duration) (t3code.Pairing, error) {
	defer t3Links.forget()
	t3, err := t3code.Find()
	if err != nil {
		return t3code.Pairing{}, err
	}
	return t3.Pair(ctx, label, lasts)
}

func (cliBackend) T3Links(ctx context.Context) (t3code.Access, error) {
	return t3Links.get(ctx, "", t3LinksFor, func() (t3code.Access, error) { return readT3Links(ctx) })
}

// t3Links spares the machine: each look starts three programs of T3 Code's, and every open dashboard asks.
var t3Links discoveryCache[string, t3code.Access]

const t3LinksFor = 30 * time.Second

func readT3Links(ctx context.Context) (t3code.Access, error) {
	t3, err := t3code.Find()
	if err != nil {
		return t3code.Access{}, err
	}
	// Without Tailscale the links are still worth showing, only without their devices' names.
	st, _ := (tailnet.CLI{Bin: tailscaleBin()}).Status(ctx)
	return t3.Access(ctx, st)
}

func (cliBackend) T3CodeWaiting(ctx context.Context, id string) (bool, error) {
	t3, err := t3code.Find()
	if err != nil {
		return false, err
	}
	return t3.CodeWaiting(ctx, id)
}

func (cliBackend) T3Revoke(ctx context.Context, sessionID string) error {
	defer t3Links.forget()
	t3, err := t3code.Find()
	if err != nil {
		return err
	}
	return t3.Revoke(ctx, sessionID)
}

func (cliBackend) T3Unlink(ctx context.Context, environmentID string) error {
	defer t3Links.forget()
	t3, err := t3code.Find()
	if err != nil {
		return err
	}
	return t3.Unlink(ctx, environmentID)
}

func (cliBackend) T3Link(ctx context.Context, url, code, environmentID string) error {
	defer t3Links.forget()
	t3, err := t3code.Find()
	if err != nil {
		return err
	}
	return t3.Link(ctx, url, code, environmentID)
}

func (cliBackend) SyncT3(ctx context.Context) (string, error) { return syncT3Links(ctx) }

func (cliBackend) T3EnableLinking() error {
	t3, err := t3code.Find()
	if err != nil {
		return err
	}
	_, err = t3.EnableLinking()
	return err
}

func (cliBackend) T3Setup(ctx context.Context) error { return setUpT3(ctx) }

func (cliBackend) SetT3Startup(ctx context.Context, to t3code.Startup) error {
	t3, err := t3code.Find()
	if err != nil {
		return err
	}
	if err := t3.SetStartup(ctx, to); err != nil {
		return err
	}
	cfg, err := config.Load()
	if err != nil {
		return errNotInstalled
	}
	cfg.T3Startup = string(to)
	return config.Save(cfg)
}

// t3Startup is how you chose T3 Code to start here; its service unless you said otherwise.
func t3Startup() t3code.Startup {
	cfg, err := config.Load()
	if err != nil || cfg.T3Startup == "" {
		return t3code.StartService
	}
	return t3code.Startup(cfg.T3Startup)
}

// t3Machine is one machine's T3 Code, here or reached through its dashboard over the tailnet.
type t3Machine struct {
	tailnet.Node
	address string
	self    bool
	state   webui.T3State
}

// T3 accepts plain HTTP for MagicDNS and Tailscale IPv6, but rejects CGNAT IPv4 addresses.
func t3TailnetURL(st tailnet.Status, node tailnet.Node, port int) string {
	if port == 0 {
		return ""
	}
	if st.MagicDNS && strings.HasSuffix(strings.TrimSuffix(node.DNSName, "."), ".ts.net") {
		return st.HTTPURL(node, port)
	}
	if node.IPv6 != "" {
		return "http://" + net.JoinHostPort(node.IPv6, strconv.Itoa(port))
	}
	return ""
}

// syncT3Links makes an immediate pass in both directions after setup or on request.
func syncT3Links(ctx context.Context) (string, error) {
	_, quotaErr := fixT3QuotaKeys(ctx)
	summary, linkErr := reconcileT3Links(ctx, false)
	return summary, errors.Join(quotaErr, linkErr)
}

// reconcileT3Links pairs discovered T3 environments. Each daemon owns its outgoing links.
func reconcileT3Links(ctx context.Context, outgoingOnly bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 70*time.Second)
	defer cancel()
	cfg, err := config.Load()
	if err != nil {
		return "", errNotInstalled
	}
	ts, err := tailnet.CLI{Bin: cfg.Tailscale}.Status(ctx)
	if err != nil {
		return "", fmt.Errorf("Tailscale: %w", err)
	}
	if !ts.Running || ts.Self.IP == "" {
		return "", errors.New("Tailscale has no local Tailnet address")
	}
	local := cliBackend{}.T3State(ctx)
	var observed []history.Signal
	record := func(machine, check, state string) {
		observed = append(observed, history.Signal{Machine: machine, Check: check, State: state})
	}
	defer func() {
		if err := history.Local().Observe(time.Now().UTC(), observed); err != nil {
			log.Printf("T3 history: %v", err)
		}
	}()
	record(ts.Self.Name, "T3 linking", t3Readiness(local))
	if outgoingOnly && (!local.Installed || !local.LinkingOn) {
		return "", nil
	}
	machines := []t3Machine{{Node: ts.Self, address: t3TailnetURL(ts, ts.Self, local.Port), self: true, state: local}}
	for _, p := range ts.Peers {
		if ctx.Err() != nil {
			return "", ctx.Err()
		}
		if !p.Online || p.Expired || !ts.SameOwner(p) {
			continue
		}
		if p.Mobile() && !t3code.LinksTo(local.Linked, "", p.IP, p.IPv6, p.Name, p.DNSName) {
			record(p.Name, "T3 linking", "Mobile client")
			continue
		}
		var st webui.T3State
		probe, done := context.WithTimeout(ctx, 12*time.Second)
		err := bridgeCall(probe, p.Name, http.MethodGet, "t3", nil, &st)
		done()
		if err != nil {
			record(p.Name, "T3 linking", "Status unavailable")
			continue
		}
		record(p.Name, "T3 linking", t3Readiness(st))
		if st.Installed {
			machines = append(machines, t3Machine{Node: p, address: t3TailnetURL(ts, p, st.Port), state: st})
		}
	}
	linked, failed := 0, []string{}
	var ready []t3Machine
	for _, m := range machines {
		switch {
		case !m.state.Installed:
			continue
		case !m.state.LinkingOn:
			failed = append(failed, m.Name+": linking is off there; press Set Up Again under its name")
		case !m.state.NetworkAccess || m.state.AwaitsRestart:
			failed = append(failed, m.Name+": enable T3 Code Network access and reopen T3 Code")
		case m.state.Problem != "":
			failed = append(failed, fmt.Sprintf("%s: %s", m.Name, m.state.Problem))
		case m.address == "":
			failed = append(failed, m.Name+": T3 linking needs MagicDNS or a Tailscale IPv6 address")
		default:
			ready = append(ready, m)
		}
	}
	for _, from := range ready {
		if outgoingOnly && !from.self {
			continue
		}
		for _, to := range ready {
			if err := ctx.Err(); err != nil {
				return "", fmt.Errorf("T3 linking after %d new links: %w", linked, err)
			}
			if from.IP == to.IP {
				continue
			}
			if t3code.LinksTo(from.state.Linked, to.state.EnvironmentID, to.IP, to.IPv6, to.Name, to.DNSName) {
				if from.self {
					record(to.Name, "T3 link from here", "Paired")
				}
				continue
			}
			if err := linkT3(ctx, from, to); err != nil {
				if from.self {
					record(to.Name, "T3 link from here", "Pairing failed")
				}
				failed = append(failed, fmt.Sprintf("%s → %s: %v", from.Name, to.Name, err))
				continue
			}
			if from.self {
				record(to.Name, "T3 link from here", "Paired")
			}
			linked++
		}
	}
	summary := fmt.Sprintf("T3 Code on %d machine(s); %d new link(s).", len(ready), linked)
	if len(failed) > 0 {
		return summary, errors.New(summary + " Not linked: " + strings.Join(failed, "; "))
	}
	return summary, nil
}

func t3Readiness(st webui.T3State) string {
	switch {
	case !st.Installed:
		return "CLI absent"
	case !st.LinkingOn:
		return "Linking off"
	case !st.NetworkAccess:
		return "Network access off"
	case st.AwaitsRestart:
		return "Restart needed"
	case st.Problem != "":
		return "Environment list unavailable"
	case st.Address == "":
		return "Tailnet address unavailable"
	default:
		return "Ready"
	}
}

// linkT3 has from's T3 link to to's with a pairing code minted on to.
func linkT3(ctx context.Context, from, to t3Machine) error {
	label := "spillup:" + from.Name
	var code string
	if to.self {
		p, err := cliBackend{}.T3Pair(ctx, label, t3code.CodeLasts)
		if err != nil {
			return err
		}
		code = p.Credential
	} else {
		var answer struct {
			Code string `json:"code"`
		}
		if err := bridgeCall(ctx, to.Name, http.MethodPost, "t3/pair", map[string]string{"label": label}, &answer); err != nil {
			return err
		}
		code = answer.Code
	}
	if code == "" {
		return fmt.Errorf("%s returned no pairing code", to.Name)
	}
	if from.self {
		return cliBackend{}.T3Link(ctx, to.address, code, to.state.EnvironmentID)
	}
	return bridgeCall(ctx, from.Name, http.MethodPost, "t3/link", map[string]string{"url": to.address, "code": code, "environment_id": to.state.EnvironmentID}, nil)
}

// bridgeError is another machine's refusal of a call, by its HTTP status.
type bridgeError struct {
	code    int
	machine string
	message string
}

func (e bridgeError) Error() string {
	return fmt.Sprintf("%s: %s", e.machine, strings.TrimSpace(e.message+" "+http.StatusText(e.code)))
}

// bridgeCall calls another machine's dashboard over the tailnet, with this machine's keys, as this machine's own upkeep.
func bridgeCall(ctx context.Context, machine, method, path string, in, out any) error {
	return bridgeAs(ctx, "", machine, method, path, in, out)
}

// bridgeAs calls it for the user of device, whom that machine's Security settings then judge.
func bridgeAs(ctx context.Context, device, machine, method, path string, in, out any) error {
	rm, err := cliBackend{}.Remote(ctx, machine)
	if err != nil {
		return err
	}
	var body io.Reader
	if in != nil {
		data, _ := json.Marshal(in)
		body = bytes.NewReader(data)
	}
	ctx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, rm.Base.String()+webui.BridgePrefix+"/api/"+path, body)
	if err != nil {
		return err
	}
	for k, v := range rm.Header {
		req.Header[k] = v
	}
	req.Header.Set("Content-Type", "application/json")
	if device != "" {
		req.Header.Set(webui.DeviceHeader, device)
	}
	resp, err := directMachineClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode/100 != 2 {
		if refused := webui.RefusalFrom(resp.StatusCode, data); refused != nil {
			return refused
		}
		var e api.Error
		_ = json.Unmarshal(data, &e)
		return bridgeError{resp.StatusCode, machine, e.Error.Message}
	}
	if out == nil {
		return nil
	}
	return json.Unmarshal(data, out)
}

// keepT3Linked picks up new peers and retries after a machine comes back online.
func keepT3Linked(ctx context.Context, logger *log.Logger) {
	for ; ctx.Err() == nil; sleepCtx(ctx, t3SyncEvery) {
		if n, err := fixT3QuotaKeys(ctx); err != nil {
			logger.Printf("T3 Code quota: %v", err)
		} else if n > 0 {
			logger.Printf("T3 Code quota: gave %d source(s) the management key", n)
		}
		if summary, err := reconcileT3Links(ctx, true); err != nil {
			logger.Printf("T3 Code: %v", err)
		} else if summary != "" && !strings.HasSuffix(summary, "0 new link(s).") {
			logger.Printf("T3 Code: %s", summary)
		}
	}
}

// setUpT3 installs T3 Code's command line where it's missing, and runs its background service at boot, reachable on the LAN and tailnet, with linked
// environments on, so the machine holding the accounts can link it to the others.
func setUpT3(ctx context.Context) error {
	t3, err := t3code.Find()
	if errors.Is(err, t3code.ErrNotInstalled) {
		step("Installing T3 Code's command line")
		if err := t3code.InstallCLI(ctx); err != nil {
			return err
		}
		if t3, err = t3code.Find(); err != nil {
			return fmt.Errorf("T3's installer ran, but its command isn't where spillup looks: %w", err)
		}
	}
	if err != nil {
		return err
	}
	if changed, err := t3.EnableLinking(); err != nil {
		return err
	} else if changed {
		step("Turned on T3 Code's linked environments")
	}
	if changed, err := t3.EnableNetworkAccess(); err != nil {
		return err
	} else if changed {
		step("Turned on the T3 Code app's Network access: restart T3 Code once so your other machines can reach it")
	}
	if n, err := fixT3QuotaKeys(ctx); err != nil {
		return err
	} else if n > 0 {
		step("Gave T3 Code's usage limits CLIProxyAPI's management key, which they need to read quotas")
	}
	if t3Startup() == t3code.StartService {
		step("Starting T3 Code's background service at boot, on your LAN and tailnet (a pairing code guards it)")
		if err := t3.Up(ctx); err != nil {
			return err
		}
	} else if t3.StartsWith(ctx) != t3Startup() {
		step("Having T3 Code start the way you chose")
		if err := t3.SetStartup(ctx, t3Startup()); err != nil {
			return err
		}
	}
	if summary, err := reconcileT3Links(ctx, false); err != nil {
		step("T3 Code linking will be retried automatically: %v", err)
	} else {
		step("%s", summary)
	}
	return nil
}

// fixT3QuotaKeys gives T3 Code's usage-limit sources that read the local router or the shared hub its management
// key, in place of the API key they're often given, which CLIProxyAPI refuses for quotas.
func fixT3QuotaKeys(ctx context.Context) (int, error) {
	home, err := t3code.Home()
	if err != nil {
		return 0, nil
	}
	cfg, err := config.Load()
	if err != nil || !cfg.Hold.CanHold() {
		return 0, nil
	}
	s, err := config.LoadSecrets(cfg)
	if err != nil {
		return 0, nil
	}
	return (t3code.T3{Home: home}).FixQuotaKeys(quotaEndpoints(ctx, cfg, s), s.ManagementPassword)
}

// staleT3QuotaSources are those fixT3QuotaKeys would fix.
func staleT3QuotaSources(ctx context.Context, t3 t3code.T3) int {
	cfg, err := config.Load()
	if err != nil || !cfg.Hold.CanHold() {
		return 0
	}
	s, err := config.LoadSecrets(cfg)
	if err != nil {
		return 0
	}
	n, _ := t3.StaleQuotaSources(quotaEndpoints(ctx, cfg, s), s.ManagementPassword)
	return n
}

func quotaEndpoints(ctx context.Context, cfg config.Config, s config.Secrets) []t3code.QuotaEndpoint {
	if !cfg.Hold.CanHold() || s.ManagementPassword == "" {
		return nil
	}
	ctx, cancel := context.WithTimeout(ctx, 12*time.Second)
	defer cancel()
	client := api.Client{HTTP: directMachineClient}
	base := localService(cfg, "").base
	var r api.Report
	if err := client.Get(ctx, base+api.PathState, &r); err != nil || r.Name == "" {
		return nil
	}
	// Ask for a challenge response before trusting the status or assigning any key. The probe sends no secret.
	leader, proof, err := client.AskLeader(ctx, base, r.Name, s)
	if err != nil || proof != api.KnowsPassword || !leader.Hold.CanHold() {
		return nil
	}
	gateway := t3code.QuotaEndpoint{Port: cfg.Port, Hosts: []string{"127.0.0.1"}}
	// localhost may select an IPv6 listener; Spillup and its managed proxy bind IPv4 loopback.
	ips, err := net.DefaultResolver.LookupHost(ctx, "localhost")
	if err == nil && len(ips) > 0 && slices.Contains(ips, "127.0.0.1") && !slices.ContainsFunc(ips, func(ip string) bool { return ip != "127.0.0.1" }) {
		gateway.Hosts = append(gateway.Hosts, "localhost")
	}
	endpoints := []t3code.QuotaEndpoint{}
	if leader.Leading && r.Leading && r.ProxyRunning && cfg.ProxyPort > 0 && r.ManagedProxyPort == cfg.ProxyPort && cfg.ProxyPort != cfg.Port && cfg.ProxyPort != cfg.OwnProxyPort {
		endpoints = append(endpoints, t3code.QuotaEndpoint{Port: cfg.ProxyPort, Hosts: slices.Clone(gateway.Hosts)})
	}
	st, err := (tailnet.CLI{Bin: cfg.Tailscale}).Status(ctx)
	if err == nil && st.Running && st.Self.Name == r.Name {
		add := func(n tailnet.Node) {
			gateway.Hosts = append(gateway.Hosts, n.IP, n.IPv6)
			if st.MagicDNS {
				gateway.Hosts = append(gateway.Hosts, n.DNSName, n.Name)
			}
		}
		add(st.Self)
		if peer, ok := st.Peer(r.Leader); !r.Leading && ok && st.SameOwner(peer) && peer.Online && !peer.Expired && peer.IP != "" {
			base := "http://" + net.JoinHostPort(peer.IP, strconv.Itoa(cfg.Port))
			l, proof, err := client.AskLeader(ctx, base, peer.Name, s)
			if err == nil && proof == api.KnowsPassword && l.Leading {
				add(peer)
			}
		}
	}
	return append(endpoints, gateway)
}

// selfTailnetIP is this machine's Tailscale address, or "" while Tailscale isn't up.
func selfTailnetIP(ctx context.Context) string {
	cfg, _ := config.Load()
	st, err := tailnet.CLI{Bin: cfg.Tailscale}.Status(ctx)
	if err != nil {
		return ""
	}
	return st.Self.IP
}
