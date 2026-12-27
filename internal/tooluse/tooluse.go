// Package tooluse counts which tools and MCP servers your agents ran, from the transcripts Claude Code and Codex
// already keep on this machine. It keeps counts only, never what was said. Models and tokens come from T3 Code.
package tooluse

import (
	"maps"
	"strings"
	"time"
)

// Day is what one day's agents ran.
type Day struct {
	Tools   map[string]int64 `json:"tools"`
	Servers map[string]int64 `json:"servers"`
}

func newDay() *Day { return &Day{Tools: map[string]int64{}, Servers: map[string]int64{}} }

func (d *Day) clone() *Day {
	out := newDay()
	maps.Copy(out.Tools, d.Tools)
	maps.Copy(out.Servers, d.Servers)
	return out
}

const dayFormat = time.DateOnly

// keepDays is how far back days are kept, and transcripts read.
const keepDays = 120

func dayOf(t time.Time) string { return t.Local().Format(dayFormat) }

// mcpServer names the server behind a tool both agents call mcp__server__tool.
func mcpServer(tool string) (server string, ok bool) {
	rest, ok := strings.CutPrefix(tool, "mcp__")
	if !ok {
		return "", false
	}
	server, _, ok = strings.Cut(rest, "__")
	return server, ok && server != ""
}
