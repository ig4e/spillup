package tooluse

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func counterAt(t *testing.T) (*Counter, string) {
	t.Helper()
	home := t.TempDir()
	return &Counter{Path: filepath.Join(home, "state", "tools.gob"), Homes: func() Homes {
		return Homes{Claude: []string{filepath.Join(home, "claude")}, Codex: []string{filepath.Join(home, "codex")}}
	}}, home
}

func put(t *testing.T, path string, lines ...string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if _, err := f.WriteString(strings.Join(lines, "\n") + "\n"); err != nil {
		t.Fatal(err)
	}
}

func today(t *testing.T, c *Counter) *Day {
	t.Helper()
	c.mu.Lock()
	if c.k == nil {
		c.k = load(c.Path)
	}
	c.mu.Unlock()
	c.look(t.Context())
	d := c.Summary(t.Context(), 1, c.k.Updated).Days[dayOf(time.Now())]
	if d == nil {
		return newDay()
	}
	return d
}

func claudeLine(id, tool string) string {
	return `{"type":"assistant","timestamp":"` + time.Now().UTC().Format(time.RFC3339Nano) + `","message":{"content":[{"type":"text"},{"type":"tool_use","id":"` + id + `","name":"` + tool + `"}]}}`
}

func TestACallCountsOnceHoweverOftenItsConversationIsCopied(t *testing.T) {
	c, home := counterAt(t)
	plane := claudeLine("t1", "mcp__plane__workitem")
	put(t, filepath.Join(home, "claude/projects/p/a.jsonl"), plane, `{"type":"user","text":"tool_use\" mcp__fake__x"}`)
	put(t, filepath.Join(home, "claude/projects/p/resumed.jsonl"), plane, claudeLine("t2", "Bash"))
	d := today(t, c)
	if d.Servers["plane"] != 1 || d.Tools["Bash"] != 1 || d.Tools["mcp__plane__workitem"] != 1 || len(d.Tools) != 2 {
		t.Errorf("tools %v, servers %v", d.Tools, d.Servers)
	}
}

func TestCodexKeepsAnMCPToolsServerApart(t *testing.T) {
	c, home := counterAt(t)
	at := `"timestamp":"` + time.Now().UTC().Format(time.RFC3339Nano) + `"`
	put(t, filepath.Join(home, "codex/sessions/2026/01/01/rollout-1.jsonl"),
		`{`+at+`,"payload":{"type":"function_call","name":"search","namespace":"mcp__docs__","call_id":"c1"}}`,
		`{`+at+`,"payload":{"type":"custom_tool_call","name":"exec","call_id":"c2"}}`,
		`{`+at+`,"payload":{"type":"function_call_output","call_id":"c1"}}`)
	d := today(t, c)
	if d.Servers["docs"] != 1 || d.Tools["mcp__docs__search"] != 1 || d.Tools["exec"] != 1 || len(d.Tools) != 2 {
		t.Errorf("tools %v, servers %v", d.Tools, d.Servers)
	}
}

func TestOnlyNewLinesAreReadAfterARestart(t *testing.T) {
	c, home := counterAt(t)
	path := filepath.Join(home, "claude/projects/p/a.jsonl")
	put(t, path, claudeLine("m1", "Bash"))
	today(t, c)
	half := claudeLine("m2", "Bash")
	f, _ := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o600)
	_, _ = f.WriteString(half[:40])
	restarted := &Counter{Path: c.Path, Homes: c.Homes}
	if got := today(t, restarted).Tools["Bash"]; got != 1 {
		t.Fatalf("a half-written line changed the count: %d", got)
	}
	_, _ = f.WriteString(half[40:] + "\n")
	f.Close()
	if got := today(t, restarted).Tools["Bash"]; got != 2 {
		t.Errorf("after the line was finished: %d", got)
	}
	if err := os.WriteFile(c.Path, []byte("damaged"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := today(t, &Counter{Path: c.Path, Homes: c.Homes}).Tools["Bash"]; got != 2 {
		t.Errorf("a damaged file wasn't counted again from the transcripts: %d", got)
	}
}

func TestAnOverlongLineIsSkippedNotHeld(t *testing.T) {
	c, home := counterAt(t)
	put(t, filepath.Join(home, "claude/projects/p/a.jsonl"), `{"type":"user","image":"`+strings.Repeat("x", longestLine+1)+`"}`, claudeLine("m1", "Bash"))
	if got := today(t, c).Tools["Bash"]; got != 1 {
		t.Errorf("the line after it was lost: %d", got)
	}
}
