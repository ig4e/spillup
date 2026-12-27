package main

import (
	"context"
	"path/filepath"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/agentconfig"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/t3code"
	"github.com/darkyeg/spinup/internal/tooluse"
)

// agentTools is shared by every dashboard this process serves, so transcripts are read once.
var agentTools = sync.OnceValue(func() *tooluse.Counter {
	return &tooluse.Counter{Path: filepath.Join(config.StateDir(), "tool-use.gob"), Homes: func() tooluse.Homes {
		homes := agentconfig.HostHomes()
		return tooluse.Homes{Claude: append(homes.T3.Claude, homes.Claude), Codex: append(homes.T3.Codex, homes.Codex)}
	}}
})

func (cliBackend) ToolUse(ctx context.Context, days int) tooluse.Summary {
	return agentTools().Summary(ctx, days, time.Now())
}

type usageAsked struct {
	since, until, zone string
}

// t3Usage keeps an answer for a minute: every open dashboard on the tailnet asks each machine for it.
var t3Usage discoveryCache[usageAsked, t3code.Usage]

const t3UsageFor = time.Minute

func (cliBackend) T3Usage(ctx context.Context, since, until time.Time, zone string) (t3code.Usage, error) {
	t3, err := t3code.Find()
	if err != nil {
		return t3code.Usage{}, err
	}
	asked := usageAsked{since.Format(time.DateOnly), until.Format(time.DateOnly), zone}
	return t3Usage.get(ctx, asked, t3UsageFor, func() (t3code.Usage, error) { return t3.Usage(ctx, since, until, zone) })
}
