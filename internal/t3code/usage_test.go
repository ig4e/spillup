package t3code

import (
	"encoding/json"
	"testing"
)

func TestReplyInWaitsForItsOwnAnswer(t *testing.T) {
	for name, c := range map[string]struct {
		message   string
		found, ok bool
	}{
		"a ping":                {`{"_tag":"Pong"}`, false, true},
		"another call's answer": {`[{"_tag":"Exit","requestId":"9","exit":{"_tag":"Success","value":{"n":9}}}]`, false, true},
		"its answer in a list":  {`[{"_tag":"Pong"},{"_tag":"Exit","requestId":"1","exit":{"_tag":"Success","value":{"n":7}}}]`, true, true},
		"a refusal":             {`{"_tag":"Exit","requestId":"1","exit":{"_tag":"Failure","cause":[]}}`, false, false},
		"an unknown method":     {`{"_tag":"Defect","defect":"Unknown request tag"}`, false, false},
		"noise":                 {`not json`, false, true},
	} {
		got, found, err := replyIn[struct{ N int }]([]byte(c.message), "1")
		if found != c.found || (err == nil) != c.ok || found && got.N != 7 {
			t.Errorf("%s: %+v, found %v, %v", name, got, found, err)
		}
	}
}

func TestDescribeUsageLeavesOutFoldersThatArentThere(t *testing.T) {
	var raw rawUsage
	if err := json.Unmarshal([]byte(`{"buckets":[{"day":"2026-12-27","provider":"claude","model":"m","totals":{"uncachedInputTokens":1,"cachedInputTokens":2,"cacheCreationTokens":3,"outputTokens":4},"costUsd":0.5,"records":2,"sessions":1}],
		"sources":[{"fingerprint":{"hostId":"h","provider":"claude","resolvedHomePath":"/c","volumeId":"1"},"status":"ok","refreshing":true},
		{"fingerprint":{"hostId":"h","provider":"grok","resolvedHomePath":"/g","volumeId":""},"status":"missing"},
		{"fingerprint":{"hostId":"h","provider":"codex","resolvedHomePath":"/x","volumeId":"1"},"status":"partial"}]}`), &raw); err != nil {
		t.Fatal(err)
	}
	got := describeUsage(raw)
	if len(got.Buckets) != 1 || got.Buckets[0].Written != 3 || got.Buckets[0].CostUSD != 0.5 || !got.Refreshing {
		t.Errorf("usage = %+v", got)
	}
	if len(got.Sources) != 2 || len(got.Incomplete) != 1 || got.Incomplete[0] != "codex" {
		t.Errorf("sources %v, incomplete %v", got.Sources, got.Incomplete)
	}
}
