// Package api is what spinup services and the spinup command say to each other over HTTP.
package api

import (
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/leadership"
	"github.com/darkyeg/spinup/internal/library"
	"github.com/darkyeg/spinup/internal/logins"
)

const (
	// KeyHeader carries the management password.
	KeyHeader = "X-Spinup-Key"
	// APIKeyHeader carries the API key, which every machine knows: enough to share the library.
	APIKeyHeader = "X-Spinup-API-Key"
	// ForwardedHeader names the sending machine; a request carrying it is never forwarded again.
	ForwardedHeader = "X-Spinup-Forwarded"
	// HoldHeader lets machines learn about each other the moment one calls another.
	HoldHeader = "X-Spinup-Hold"
	// NotHoldingHeader marks a 503 from a machine that no longer holds the accounts: the request never ran, so the sender may retry it.
	NotHoldingHeader = "X-Spinup-Not-Holding"
)

const (
	PathLeader   = "/spinup/leader"   // public; proves what its machine knows
	PathState    = "/spinup/state"    // keyed between machines, open on localhost
	PathLogins   = "/spinup/logins"   // GET the complete set, POST some to merge
	PathSecrets  = "/spinup/secrets"  // for a new standby
	PathReceive  = "/spinup/receive"  // the leader hands this machine the accounts
	PathHandoff  = "/spinup/handoff"  // the user moves the accounts
	PathTakeover = "/spinup/takeover" // the user makes this machine lead; localhost only
	PathStop     = "/spinup/stop"     // the user stops this service gracefully; localhost only
	PathRestart  = "/spinup/restart"  // restart the proxy after an update, if this machine holds the accounts; localhost only
	PathRole     = "/spinup/role"     // switch this machine between hub and standby
	PathMain     = "/spinup/main"     // the user makes one machine the only hub; localhost only
	PathMode     = "/spinup/mode"     // main machine only, or login copies on standbys; the hub decides
	PathJoin     = "/spinup/join"     // a new machine on your own Tailscale account asks for the keys; tailnet only
	PathOwn      = "/spinup/own"      // the model families this machine serves with its own logins; localhost only, with the API key

	PathLibrary         = "/spinup/library"       // GET this machine's library, POST a newer one or fetched copies; with the API key
	PathLibraryState    = "/spinup/library/state" // when this machine's library last changed; with the API key
	PathLibrarySync     = "/spinup/library/sync"  // catch up with the other machines now, before an edit; localhost only
	PathLibraryArtifact = "/spinup/library/artifacts/"
)

// Leader is public: it names who holds the accounts, with proofs of the secrets its machine knows.
type Leader struct {
	Name string      `json:"name"`
	Hold config.Hold `json:"hold"`
	// Leading and Starting both claim the accounts: Starting is a proxy that is coming up.
	Leading       bool   `json:"leading"`
	Starting      bool   `json:"starting,omitempty"`
	Leader        string `json:"leader"`
	Epoch         int64  `json:"epoch"`
	APIKeyProof   string `json:"api_key_proof,omitempty"`
	PasswordProof string `json:"password_proof,omitempty"`
}

type Logins struct {
	From  string `json:"from"`
	Epoch int64  `json:"epoch"`
	// Complete: Files is everything the sender has, so a login missing from it was removed there.
	Complete bool          `json:"complete"`
	Files    []logins.File `json:"files"`
}

// Library is a machine's library: when it last changed, and its files.
type Library struct {
	Protocol int            `json:"protocol,omitempty"`
	Stamp    library.Stamp  `json:"stamp"`
	Files    []library.File `json:"files"`
}

// LibraryState says when a machine's library last changed and which fetched copies it holds.
type LibraryState struct {
	Protocol    int           `json:"protocol,omitempty"`
	HasMCP      bool          `json:"has_mcp,omitempty"`
	HasPackages bool          `json:"has_packages,omitempty"`
	Artifacts   []string      `json:"artifacts,omitempty"`
	Required    []string      `json:"required,omitempty"`
	Stamp       library.Stamp `json:"stamp"`
	Fetched     []string      `json:"fetched,omitempty"`
}

type Handoff struct {
	To string `json:"to"`
}

// Role switches a machine between hub and standby.
type Role struct {
	Hold config.Hold `json:"hold"`
}

// Mode is the fleet's choice of where the logins live.
type Mode struct {
	HubOnly bool `json:"hub_only"`
}

// Join asks a holder for the keys a new machine needs: the API key, and the dashboard password for a standby.
type Join struct {
	Hold config.Hold `json:"hold"`
}

// Own names the providers a machine serves with its own sign-ins instead of the shared accounts.
type Own struct {
	Providers []string `json:"providers"`
}

// Main names the machine that should be the only hub.
type Main struct {
	Machine string `json:"machine"`
}

// Report is a machine's state, for the other machines and for `spinup status`.
type Report struct {
	Rollout          bool        `json:"rollout,omitempty"`
	Name             string      `json:"name"`
	Hold             config.Hold `json:"hold"`
	Version          string      `json:"version"`
	Leading          bool        `json:"leading"`
	Starting         bool        `json:"starting,omitempty"`
	Epoch            int64       `json:"epoch"`
	Leader           string      `json:"leader"`
	LeaderAddr       string      `json:"leader_addr,omitempty"`
	Synced           *Sync       `json:"synced,omitempty"`
	ManagedProxyPort int         `json:"managed_proxy_port,omitempty"`
	ProxyRunning     bool        `json:"proxy_running"`
	Waiting          string      `json:"waiting,omitempty"`
	// Recovering: this machine had the accounts, let go of them, and takes them back by itself.
	Recovering bool              `json:"recovering,omitempty"`
	InFlight   int               `json:"in_flight,omitempty"`
	Accounts   []logins.Summary  `json:"accounts,omitempty"`
	Peers      []leadership.Peer `json:"peers,omitempty"`
	// Own are the model families this machine serves with its own logins; OwnRunning is their proxy.
	Own        []string `json:"own,omitempty"`
	HubOnly    bool     `json:"hub_only,omitempty"`
	OwnRunning bool     `json:"own_running,omitempty"`
	// PID is the service's process, so a restart can end it when it can't be asked to stop.
	PID int `json:"pid,omitempty"`
}

// Sync is this machine's last complete copy of the leader's logins. The age is measured here, so
// machines with different clocks still agree on it.
type Sync struct {
	Epoch      int64 `json:"epoch"`
	SecondsAgo int   `json:"seconds_ago"`
}

// Fresh reports whether this machine holds a recent complete copy of the requested epoch.
func (s *Sync) Fresh(epoch int64) bool {
	return s != nil && s.Epoch == epoch && s.SecondsAgo >= 0 && s.SecondsAgo < 120
}

// Error is the body of every failed request.
type Error struct {
	Error struct {
		Message string `json:"message"`
	} `json:"error"`
}
