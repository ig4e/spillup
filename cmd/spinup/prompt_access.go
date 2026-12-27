package main

import (
	"context"
	"log"

	"github.com/darkyeg/spinup/internal/access"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/webui"
)

// promptAtDesktop shows each waiting device to whoever sits at this machine, so nobody has to have the dashboard
// open; the dashboard's Security page shows the same question.
func promptAtDesktop(logger *log.Logger) {
	policy := func() access.Policy {
		cfg, err := config.Load()
		if err != nil {
			return access.Policy{}
		}
		return cfg.AccessPolicy()
	}
	webui.PromptForAccess(policy, func(ctx context.Context, question string) (allow, answered bool) {
		reply, err := inDesktop(ctx, desktopJob{Question: question})
		if err != nil {
			if ctx.Err() == nil {
				logger.Printf("access: %v", err)
			}
			return false, false
		}
		return reply.Yes, true
	})
}
