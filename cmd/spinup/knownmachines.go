package main

import (
	"context"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/atomicfile"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/wake"
	"github.com/darkyeg/spinup/internal/webui"
)

// knownMachine is what spillup remembers of a machine of the fleet for when it's off.
type knownMachine struct {
	Hold  config.Hold `json:"hold,omitempty"`
	Cards []string    `json:"cards,omitempty"`
}

func (k knownMachine) equal(o knownMachine) bool {
	return k.Hold == o.Hold && slices.Equal(k.Cards, o.Cards)
}

type machineMemory struct {
	mu   sync.Mutex
	path func() string
}

var remembered = &machineMemory{path: func() string { return filepath.Join(config.StateDir(), "known-machines.json") }}

func (m *machineMemory) all() map[string]knownMachine {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.read()
}

func (m *machineMemory) read() map[string]knownMachine {
	known := map[string]knownMachine{}
	if data, err := os.ReadFile(m.path()); err == nil {
		_ = json.Unmarshal(data, &known)
	}
	return known
}

// keep writes only what changed, as every look at the fleet comes through here.
func (m *machineMemory) keep(seen map[string]knownMachine) {
	m.mu.Lock()
	defer m.mu.Unlock()
	known := m.read()
	before := maps.Clone(known)
	maps.Copy(known, seen)
	if maps.EqualFunc(before, known, knownMachine.equal) {
		return
	}
	if data, err := json.MarshalIndent(known, "", "  "); err == nil {
		_ = atomicfile.Write(m.path(), data, 0o600)
	}
}

// wakeWithin bounds each machine that is asked to call the sleeping one.
const wakeWithin = 6 * time.Second

// Wake calls a sleeping machine from here and from every machine that is on: whichever shares its network reaches it.
func (b cliBackend) Wake(ctx context.Context, device, machine string) error {
	cards := remembered.all()[machine].Cards
	if len(cards) == 0 {
		return errors.New("spillup learns how to wake a machine while it's on; it hasn't yet for " + machine)
	}
	machines, err := b.ManagedMachines(ctx)
	if err != nil {
		return err
	}
	var wg sync.WaitGroup
	reached := make(chan struct{}, len(machines)+1)
	try := func(send func() error) {
		wg.Go(func() {
			if send() == nil {
				reached <- struct{}{}
			}
		})
	}
	try(func() error { return wake.Send(cards) })
	for _, m := range machines {
		if m.IsSelf || !m.Online || m.Name == machine {
			continue
		}
		try(func() error {
			ctx, cancel := context.WithTimeout(ctx, wakeWithin)
			defer cancel()
			return bridgeAs(ctx, device, m.Name, http.MethodPost, "machines/wake-call", webui.WakeCall{Cards: cards}, nil)
		})
	}
	wg.Wait()
	if len(reached) == 0 {
		return errors.New("no machine could call " + machine + " awake")
	}
	return nil
}

// WakeCall does another machine's part of Wake.
func (cliBackend) WakeCall(cards []string) error { return wake.Send(cards) }
