package jsonedit

import (
	"encoding/json"
	"strings"
	"testing"
)

const commented = `{
    // Mine, "do not" touch
    "theme": "dark", /* and { this } */
    "servers": {
        "mine": { "url": "https://x.test/a//b" }, // keep, me
    },
}
`

func set(t *testing.T, text, name string, value any) string {
	t.Helper()
	out, err := Set([]byte(text), "servers", name, value)
	if err != nil {
		t.Fatal(err)
	}
	return string(out)
}

func TestSetKeepsEverythingElse(t *testing.T) {
	out := set(t, commented, "new", map[string]any{"command": "a<b"})
	for _, want := range []string{`// Mine, "do not" touch`, `/* and { this } */`, `// keep, me`, `"url": "https://x.test/a//b"`, `"command": "a<b"`, "\n        \"new\": {"} {
		if !strings.Contains(out, want) {
			t.Errorf("lost %q in:\n%s", want, out)
		}
	}
	got, err := Get([]byte(out), "servers", "new")
	if err != nil || !json.Valid(got) || !strings.Contains(string(got), "a<b") {
		t.Fatalf("Get = %s, %v", got, err)
	}
	if mine, _ := Get([]byte(out), "servers", "mine"); !json.Valid(mine) {
		t.Fatalf("mine = %s", mine)
	}
}

func TestSetThenRemoveGivesTheSameEntriesBack(t *testing.T) {
	for _, text := range []string{commented, "{}", "", "{\n  \"a\": 1\n}\n", `{"servers":{}}`, `{"servers":{"mine":1}}`, "{\n\t\"servers\": {\n\t\t\"mine\": 1\n\t}\n}"} {
		out := set(t, text, "new", map[string]any{"x": []string{"1", "}"}})
		out = set(t, out, "new", map[string]any{"x": 2})
		if got, _ := Get([]byte(out), "servers", "new"); !strings.Contains(string(got), `"x": 2`) {
			t.Fatalf("replaced = %s in\n%s", got, out)
		}
		back, err := Remove([]byte(out), "servers", "new")
		if err != nil {
			t.Fatal(err)
		}
		if got, err := Get(back, "servers", "new"); err != nil || got != nil {
			t.Fatalf("still there: %s %v", got, err)
		}
		before, _ := Get([]byte(text), "servers", "mine")
		after, err := Get(back, "servers", "mine")
		if err != nil || string(before) != string(after) {
			t.Errorf("mine was %q and is %q, %v, in\n%s", before, after, err, back)
		}
	}
}

func TestPlainFilesStayPlain(t *testing.T) {
	out := set(t, "{\n  \"a\": 1\n}\n", "new", map[string]any{"x": true})
	want := "{\n  \"a\": 1,\n  \"servers\": {\n    \"new\": {\n      \"x\": true\n    }\n  }\n}\n"
	if out != want {
		t.Errorf("got\n%s\nwant\n%s", out, want)
	}
	if !json.Valid([]byte(out)) {
		t.Error("not JSON")
	}
}

func TestBrokenFilesAreLeftAlone(t *testing.T) {
	for _, text := range []string{"[]", "{", `{"servers": []}`, `{"servers": {"a" 1}}`, "nonsense"} {
		if _, err := Set([]byte(text), "servers", "new", 1); err == nil {
			t.Errorf("edited %q", text)
		}
	}
}
