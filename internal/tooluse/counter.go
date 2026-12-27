package tooluse

import (
	"bufio"
	"bytes"
	"context"
	"encoding/gob"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/darkyeg/spinup/internal/atomicfile"
)

// Homes are the agents' config folders whose transcripts count.
type Homes struct{ Claude, Codex []string }

// kept is everything counted so far. Files says how far each transcript was read. Seen holds the calls already
// counted, by the day they were: agents copy a conversation into a new file when you resume it.
type kept struct {
	Version int
	Files   map[string]int64
	Days    map[string]*Day
	Seen    map[uint64]string
	Updated time.Time
}

const keptVersion = 1

// Counter reads only what transcripts gained since the last look, one file at a time, resting between chunks so
// the agents themselves never feel it.
type Counter struct {
	Path  string
	Homes func() Homes

	mu      sync.Mutex
	k       *kept
	running bool
	done    int64
	total   int64
}

// Summary is what the dashboard shows; Progress is under 1 while transcripts are still being read.
type Summary struct {
	Days     map[string]*Day `json:"days"`
	Updated  time.Time       `json:"updated"`
	Reading  bool            `json:"reading"`
	Progress float64         `json:"progress"`
}

// fresh is how long a look at the transcripts answers for.
const fresh = time.Minute

// Summary answers with what is counted already, and starts another look when that is old.
func (c *Counter) Summary(ctx context.Context, days int, now time.Time) Summary {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.k == nil {
		c.k = load(c.Path)
	}
	if !c.running && now.Sub(c.k.Updated) > fresh {
		c.running, c.done, c.total = true, 0, 0
		go c.look(context.WithoutCancel(ctx))
	}
	out := Summary{Days: map[string]*Day{}, Updated: c.k.Updated, Reading: c.running, Progress: 1}
	if c.running {
		out.Progress = 0
		if c.total > 0 {
			out.Progress = float64(c.done) / float64(c.total)
		}
	}
	oldest := dayOf(now.AddDate(0, 0, -days+1))
	for name, d := range c.k.Days {
		if name >= oldest {
			out.Days[name] = d.clone()
		}
	}
	return out
}

type transcript struct {
	path  string
	size  int64
	codex bool
}

func (c *Counter) look(ctx context.Context) {
	defer func() {
		c.mu.Lock()
		c.running = false
		c.mu.Unlock()
	}()
	now := time.Now()
	found := c.transcripts(now.AddDate(0, 0, -keepDays))
	var total int64
	c.mu.Lock()
	for _, t := range found {
		total += max(t.size-c.k.Files[t.path], 0)
	}
	c.total = total
	c.mu.Unlock()
	for _, t := range found {
		if ctx.Err() != nil {
			return
		}
		c.readFile(t)
	}
	c.mu.Lock()
	c.k.forget(dayOf(now.AddDate(0, 0, -keepDays)))
	c.k.Updated = time.Now()
	data := c.k.encode()
	c.mu.Unlock()
	if data != nil && os.MkdirAll(filepath.Dir(c.Path), 0o700) == nil {
		_ = atomicfile.Write(c.Path, data, 0o600)
	}
}

func (c *Counter) transcripts(since time.Time) []transcript {
	homes := c.Homes()
	var out []transcript
	walk := func(dir string, codex bool) {
		_ = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() || !strings.HasSuffix(path, ".jsonl") {
				return nil
			}
			if info, err := d.Info(); err == nil && info.ModTime().After(since) {
				out = append(out, transcript{path, info.Size(), codex})
			}
			return nil
		})
	}
	for _, h := range homes.Claude {
		walk(filepath.Join(h, "projects"), false)
	}
	for _, h := range homes.Codex {
		walk(filepath.Join(h, "sessions"), true)
		walk(filepath.Join(h, "archived_sessions"), true)
	}
	slices.SortFunc(out, func(a, b transcript) int { return strings.Compare(a.path, b.path) })
	return slices.CompactFunc(out, func(a, b transcript) bool { return a.path == b.path })
}

const (
	restEvery = 16 << 20
	rest      = 8 * time.Millisecond
	// longestLine skips a line with an embedded image or file rather than holding it.
	longestLine = 16 << 20
)

func (c *Counter) readFile(t transcript) {
	c.mu.Lock()
	offset := c.k.Files[t.path]
	c.mu.Unlock()
	if t.size == offset {
		return
	}
	if t.size < offset {
		offset = 0
	}
	f, err := os.Open(t.path)
	if err != nil {
		return
	}
	defer f.Close()
	if _, err := f.Seek(offset, io.SeekStart); err != nil {
		return
	}
	var calls reader = claudeCalls
	if t.codex {
		calls = codexCalls
	}
	in := bufio.NewReaderSize(f, 1<<20)
	var sinceRest int64
	for {
		line, n, err := nextLine(in)
		if err != nil {
			break // the last line may still be being written; the next look reads it whole
		}
		offset += n
		sinceRest += n
		if found := calls(line); len(found) > 0 {
			c.mu.Lock()
			c.k.count(found)
			c.mu.Unlock()
		}
		if sinceRest >= restEvery {
			c.advance(sinceRest)
			sinceRest = 0
			time.Sleep(rest)
		}
	}
	c.advance(sinceRest)
	c.mu.Lock()
	c.k.Files[t.path] = offset
	c.mu.Unlock()
}

func (c *Counter) advance(n int64) {
	c.mu.Lock()
	c.done += n
	c.mu.Unlock()
}

// nextLine returns a complete line and its length in the file; an overlong one comes back empty.
func nextLine(in *bufio.Reader) (line []byte, n int64, err error) {
	var long []byte
	skipping := false
	for {
		part, err := in.ReadSlice('\n')
		n += int64(len(part))
		if err == nil && long == nil && !skipping {
			return part, n, nil
		}
		if err != nil && !errors.Is(err, bufio.ErrBufferFull) {
			return nil, n, err
		}
		if skipping = skipping || len(long)+len(part) > longestLine; skipping {
			long = nil
		} else {
			long = append(long, part...)
		}
		if err == nil {
			return bytes.TrimRight(long, "\n"), n, nil
		}
	}
}

func (k *kept) count(calls []call) {
	for _, c := range calls {
		h := hashOf(c.id)
		if _, seen := k.Seen[h]; seen || c.at.IsZero() {
			continue
		}
		name := dayOf(c.at)
		k.Seen[h] = name
		d := k.Days[name]
		if d == nil {
			d = newDay()
			k.Days[name] = d
		}
		d.Tools[c.tool]++
		if server, ok := mcpServer(c.tool); ok {
			d.Servers[server]++
		}
	}
}

func (k *kept) forget(before string) {
	for name := range k.Days {
		if name < before {
			delete(k.Days, name)
		}
	}
	for h, name := range k.Seen {
		if name < before {
			delete(k.Seen, h)
		}
	}
	for path := range k.Files {
		if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
			delete(k.Files, path)
		}
	}
}

func empty() *kept {
	return &kept{Version: keptVersion, Files: map[string]int64{}, Days: map[string]*Day{}, Seen: map[uint64]string{}}
}

// load starts over from a missing, damaged or older file: everything in it can be counted again.
func load(path string) *kept {
	data, err := os.ReadFile(path)
	k := empty()
	if err != nil || gob.NewDecoder(bytes.NewReader(data)).Decode(k) != nil || k.Version != keptVersion {
		return empty()
	}
	for name, d := range k.Days {
		k.Days[name] = d.clone() // gob leaves out empty maps
	}
	return k
}

func (k *kept) encode() []byte {
	var out bytes.Buffer
	if gob.NewEncoder(&out).Encode(k) != nil {
		return nil
	}
	return out.Bytes()
}
