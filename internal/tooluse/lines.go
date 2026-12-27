package tooluse

import (
	"bytes"
	"encoding/json"
	"hash/fnv"
	"strings"
	"time"
)

type call struct {
	id, tool string
	at       time.Time
}

// reader finds the tool calls in one line of a transcript.
type reader func(line []byte) []call

var (
	claudeMark = []byte(`tool_use"`)
	codexMark  = []byte(`_call"`)
)

func claudeCalls(line []byte) []call {
	if !bytes.Contains(line, claudeMark) {
		return nil
	}
	var l struct {
		Type      string    `json:"type"`
		Timestamp time.Time `json:"timestamp"`
		Message   struct {
			Content []struct {
				Type string `json:"type"`
				ID   string `json:"id"`
				Name string `json:"name"`
			} `json:"content"`
		} `json:"message"`
	}
	if json.Unmarshal(line, &l) != nil || l.Type != "assistant" {
		return nil
	}
	var out []call
	for _, c := range l.Message.Content {
		if (c.Type == "tool_use" || c.Type == "server_tool_use") && c.ID != "" {
			out = append(out, call{c.ID, c.Name, l.Timestamp})
		}
	}
	return out
}

func codexCalls(line []byte) []call {
	if !bytes.Contains(line, codexMark) {
		return nil
	}
	var l struct {
		Timestamp time.Time `json:"timestamp"`
		Payload   struct {
			Type      string `json:"type"`
			CallID    string `json:"call_id"`
			Name      string `json:"name"`
			Namespace string `json:"namespace"`
		} `json:"payload"`
	}
	if json.Unmarshal(line, &l) != nil {
		return nil
	}
	p := l.Payload
	if p.Type != "function_call" && p.Type != "custom_tool_call" || p.Name == "" || p.CallID == "" {
		return nil
	}
	tool := p.Name
	if strings.HasPrefix(p.Namespace, "mcp__") {
		tool = strings.TrimSuffix(p.Namespace, "__") + "__" + p.Name
	}
	return []call{{p.CallID, tool, l.Timestamp}}
}

func hashOf(id string) uint64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(id))
	return h.Sum64()
}
