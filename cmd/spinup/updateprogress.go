package main

import (
	"encoding/json"
	"math"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/atomicfile"
	"github.com/darkyeg/spinup/internal/config"
	"github.com/darkyeg/spinup/internal/webui"
)

const (
	updateBeat = 3 * time.Second
	// updateSilent is when an update that said nothing counts as gone.
	updateSilent = 25 * time.Second
	// updateRemembered is how long the dashboard goes on telling how the last one ended.
	updateRemembered = 30 * time.Minute
)

// updateRecord is an update's progress in a file, because it restarts the service that shows it and goes on in
// another program half way.
type updateRecord struct {
	Phase   string    `json:"phase"`
	Step    int       `json:"step"`
	Total   int       `json:"total"`
	Part    float64   `json:"part,omitempty"`
	Beat    time.Time `json:"beat"`
	Done    bool      `json:"done,omitempty"`
	Failed  []string  `json:"failed,omitempty"`
	Version string    `json:"version,omitempty"`
}

func updateRecordPath() string { return filepath.Join(config.StateDir(), "update-progress.json") }

func readUpdateRecord() (r updateRecord, ok bool) {
	data, err := os.ReadFile(updateRecordPath())
	return r, err == nil && json.Unmarshal(data, &r) == nil
}

func (r updateRecord) running(now time.Time) bool { return !r.Done && now.Sub(r.Beat) < updateSilent }

// shown is what the dashboard tells of it.
func (r updateRecord) shown(now time.Time) webui.UpdateProgress {
	if now.Sub(r.Beat) > updateRemembered {
		return webui.UpdateProgress{}
	}
	out := webui.UpdateProgress{Phase: r.Phase, Step: r.Step, Total: r.Total, Part: r.Part, Running: r.running(now), Done: r.Done, Failed: r.Failed, Version: r.Version}
	if !out.Running && !out.Done {
		out.Done, out.Failed = true, append(out.Failed, "It stopped while: "+r.Phase)
	}
	return out
}

// updateTeller writes where an update stands, and keeps saying that it's alive through its long steps.
type updateTeller struct {
	mu   sync.Mutex
	now  updateRecord
	stop chan struct{}
}

func tellUpdate() *updateTeller {
	t := &updateTeller{stop: make(chan struct{})}
	go func() {
		beat := time.NewTicker(updateBeat)
		defer beat.Stop()
		for {
			select {
			case <-beat.C:
				t.change(func(*updateRecord) {})
			case <-t.stop:
				return
			}
		}
	}()
	return t
}

func (t *updateTeller) change(edit func(*updateRecord)) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.now.Done {
		return
	}
	edit(&t.now)
	t.now.Beat = time.Now()
	if data, err := json.Marshal(t.now); err == nil {
		_ = atomicfile.Write(updateRecordPath(), data, 0o600)
	}
}

func (t *updateTeller) at(step, total int, phase string) {
	t.change(func(r *updateRecord) { r.Step, r.Total, r.Phase, r.Part = step, total, phase, 0 })
}

// part is how much of a step's download is here, told only when it shows.
func (t *updateTeller) part(done, of int64) {
	if of <= 0 {
		return
	}
	part := float64(done) / float64(of)
	t.mu.Lock()
	moved := math.Abs(part - t.now.Part)
	t.mu.Unlock()
	if moved >= 0.02 || part >= 1 && moved > 0 {
		t.change(func(r *updateRecord) { r.Part = part })
	}
}

func (t *updateTeller) end(failed []string) {
	t.change(func(r *updateRecord) { r.Done, r.Failed, r.Version = true, failed, version })
	close(t.stop)
}

// leave hands the story to another program, which goes on telling it.
func (t *updateTeller) leave() { close(t.stop) }
