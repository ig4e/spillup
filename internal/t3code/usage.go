package t3code

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/darkyeg/spinup/internal/wsclient"
)

// Usage is T3 Code's own count of what the agents on its machine used: every provider it knows, by day and model.
type Usage struct {
	Buckets []UsageBucket `json:"buckets"`
	// Incomplete are the providers whose files T3 couldn't read in full.
	Incomplete []string `json:"incomplete,omitempty"`
	// Refreshing: T3 answered from its last scan and is reading again.
	Refreshing bool `json:"refreshing,omitempty"`
	// Sources tell clients when two machines read the same folder, so it isn't added twice.
	Sources []string `json:"sources"`
}

type UsageBucket struct {
	Day      string `json:"day"`
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Input    int64  `json:"input"`
	Cached   int64  `json:"cached"`
	Written  int64  `json:"written"`
	Output   int64  `json:"output"`
	// CostUSD is what the same use would cost through the provider's API.
	CostUSD  float64 `json:"cost_usd"`
	Sessions int     `json:"sessions"`
	Requests int     `json:"requests"`
}

type rawUsage struct {
	Buckets []struct {
		Day      string `json:"day"`
		Provider string `json:"provider"`
		Model    string `json:"model"`
		Totals   struct {
			Input   int64 `json:"uncachedInputTokens"`
			Cached  int64 `json:"cachedInputTokens"`
			Written int64 `json:"cacheCreationTokens"`
			Output  int64 `json:"outputTokens"`
		} `json:"totals"`
		CostUSD  float64 `json:"costUsd"`
		Sessions int     `json:"sessions"`
		Records  int     `json:"records"`
	} `json:"buckets"`
	Sources []struct {
		Fingerprint struct {
			HostID   string `json:"hostId"`
			Provider string `json:"provider"`
			Home     string `json:"resolvedHomePath"`
			Volume   string `json:"volumeId"`
		} `json:"fingerprint"`
		Status     string `json:"status"`
		Refreshing bool   `json:"refreshing"`
	} `json:"sources"`
}

const (
	// usageMethod and protocolVersion are T3's; a server that speaks another version refuses the call by name.
	usageMethod     = "server.getUsageSummary"
	protocolVersion = "2"
	usageLimit      = 32 << 20
	usageWithin     = 40 * time.Second
)

// ErrNotRunning means T3 Code isn't up here, so nobody can be asked.
var ErrNotRunning = errors.New("T3 Code isn't running on this machine")

// Usage asks the running T3 Code for the days since, in this machine's own time zone.
func (t T3) Usage(ctx context.Context, since, until time.Time, zone string) (Usage, error) {
	ctx, cancel := context.WithTimeout(ctx, usageWithin)
	defer cancel()
	origin, err := t.origin()
	if err != nil {
		return Usage{}, err
	}
	token, err := t.shortToken(ctx)
	if err != nil {
		return Usage{}, err
	}
	raw, err := callT3[rawUsage](ctx, origin, token, usageMethod, map[string]any{
		"sinceDay": since.Format(time.DateOnly), "untilDay": until.Format(time.DateOnly), "timeZone": zone,
		"provisional": true, "maxStaleMs": 60_000,
	})
	if err != nil {
		return Usage{}, err
	}
	return describeUsage(raw), nil
}

func describeUsage(raw rawUsage) Usage {
	out := Usage{Buckets: []UsageBucket{}, Sources: []string{}}
	for _, b := range raw.Buckets {
		out.Buckets = append(out.Buckets, UsageBucket{Day: b.Day, Provider: b.Provider, Model: b.Model, Input: b.Totals.Input,
			Cached: b.Totals.Cached, Written: b.Totals.Written, Output: b.Totals.Output, CostUSD: b.CostUSD, Sessions: b.Sessions, Requests: b.Records})
	}
	for _, s := range raw.Sources {
		if s.Status == "missing" {
			continue
		}
		f := s.Fingerprint
		out.Sources = append(out.Sources, strings.Join([]string{f.HostID, f.Provider, f.Home, f.Volume}, "|"))
		out.Refreshing = out.Refreshing || s.Refreshing
		if s.Status != "ok" {
			out.Incomplete = append(out.Incomplete, f.Provider)
		}
	}
	return out
}

// origin is where this machine's own T3 server answers, from the file it writes when it starts.
func (t T3) origin() (*url.URL, error) {
	data, err := os.ReadFile(filepath.Join(t.Home, "userdata", "server-runtime.json"))
	if err != nil {
		return nil, ErrNotRunning
	}
	var rt struct {
		Origin string `json:"origin"`
	}
	if json.Unmarshal(data, &rt) != nil {
		return nil, ErrNotRunning
	}
	u, err := url.Parse(rt.Origin)
	if err != nil || u.Scheme != "http" || !answers(u.Host) {
		return nil, ErrNotRunning
	}
	return u, nil
}

// shortToken may only read diagnostics, and is gone in a minute.
func (t T3) shortToken(ctx context.Context) (string, error) {
	out, err := t.run(ctx, "auth", "session", "issue", "--token-only", "--ttl", "1m", "--scope", "diagnostics:read", "--subject", cliSubject, "--label", "spillup")
	token := strings.TrimSpace(string(out))
	if err == nil && (token == "" || strings.ContainsAny(token, " \n")) {
		err = errors.New("t3 gave no token to read its usage with")
	}
	return token, err
}

// cliSubject marks sessions that commands open for themselves, which aren't anybody's device.
const cliSubject = "cli"

type rpcReply[T any] struct {
	Tag       string `json:"_tag"`
	RequestID string `json:"requestId"`
	Exit      struct {
		Tag   string          `json:"_tag"`
		Value T               `json:"value"`
		Cause json.RawMessage `json:"cause"`
	} `json:"exit"`
}

// callT3 makes one call to T3's own API, the way its command line does.
func callT3[T any](ctx context.Context, origin *url.URL, token, method string, payload any) (T, error) {
	var none T
	c, err := wsclient.Dial(ctx, "ws://"+origin.Host+"/ws?orchestrationProtocol="+protocolVersion, http.Header{"Authorization": {"Bearer " + token}}, usageLimit)
	if err != nil {
		return none, err
	}
	defer c.Close()
	const id = "1"
	request, err := json.Marshal(map[string]any{"_tag": "Request", "id": id, "tag": method, "payload": payload, "headers": []any{}})
	if err != nil {
		return none, err
	}
	if err := c.Send(request); err != nil {
		return none, err
	}
	for {
		message, err := c.Next()
		if err != nil {
			return none, fmt.Errorf("T3 Code didn't answer: %w", cmp.Or(ctx.Err(), err))
		}
		reply, ok, err := replyIn[T](message, id)
		if err != nil || ok {
			return reply, err
		}
	}
}

// replyIn finds the call's answer in a message, which holds one reply or a list of them.
func replyIn[T any](message []byte, id string) (value T, found bool, err error) {
	var each []json.RawMessage
	if json.Unmarshal(message, &each) != nil {
		each = []json.RawMessage{message}
	}
	for _, one := range each {
		var kind struct {
			Tag       string `json:"_tag"`
			RequestID string `json:"requestId"`
		}
		if json.Unmarshal(one, &kind) != nil {
			continue
		}
		if kind.Tag == "Defect" || kind.Tag == "ClientProtocolError" {
			return value, false, errors.New("this T3 Code doesn't report usage; update it")
		}
		if kind.Tag != "Exit" || kind.RequestID != id {
			continue
		}
		var r rpcReply[T]
		if err := json.Unmarshal(one, &r); err != nil {
			return value, false, fmt.Errorf("T3 Code's answer: %w", err)
		}
		if r.Exit.Tag != "Success" {
			return value, false, errors.New("T3 Code couldn't read its usage")
		}
		return r.Exit.Value, true, nil
	}
	return value, false, nil
}
