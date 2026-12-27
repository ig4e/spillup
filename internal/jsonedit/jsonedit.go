// Package jsonedit changes one entry of a JSON settings file people also edit, and leaves the rest as it was:
// comments, order and spacing.
package jsonedit

import (
	"bytes"
	"encoding/json"
	"errors"
	"strings"
)

var errShape = errors.New("the settings file isn't the JSON object it should be")

// member is one "key": value of an object, by where it stands in the text.
type member struct {
	key                  string
	start, value, finish int
}

// object is where an object's braces stand, and what is between them.
type object struct {
	open, close int
	members     []member
}

func (o object) find(key string) *member {
	for i := range o.members {
		if o.members[i].key == key {
			return &o.members[i]
		}
	}
	return nil
}

// Get returns the entry under section and name, or nil when there is none.
func Get(text []byte, section, name string) (json.RawMessage, error) {
	if blank(text) {
		return nil, nil
	}
	plain := withoutComments(text)
	root, err := objectAt(plain, 0)
	if err != nil {
		return nil, err
	}
	s := root.find(section)
	if s == nil {
		return nil, nil
	}
	inner, err := objectAt(plain, s.value)
	if err != nil {
		return nil, err
	}
	m := inner.find(name)
	if m == nil {
		return nil, nil
	}
	return json.RawMessage(bytes.Clone(plain[m.value:m.finish])), nil
}

// Set puts value under section and name, adding either when it's missing.
func Set(text []byte, section, name string, value any) ([]byte, error) {
	if blank(text) {
		text = []byte("{}\n")
	}
	plain := withoutComments(text)
	root, err := objectAt(plain, 0)
	if err != nil {
		return nil, err
	}
	unit := indentOf(text, root)
	s := root.find(section)
	if s == nil {
		return insert(text, root, "", unit, section, map[string]any{name: value})
	}
	inner, err := objectAt(plain, s.value)
	if err != nil {
		return nil, err
	}
	m := inner.find(name)
	if m == nil {
		return insert(text, inner, unit, unit, name, value)
	}
	body, err := encode(value, unit+unit, unit)
	if err != nil {
		return nil, err
	}
	return splice(text, m.value, m.finish, body), nil
}

// Remove takes the entry out, with the comma that held it in the list.
func Remove(text []byte, section, name string) ([]byte, error) {
	plain := withoutComments(text)
	root, err := objectAt(plain, 0)
	if err != nil {
		return nil, err
	}
	s := root.find(section)
	if s == nil {
		return text, nil
	}
	inner, err := objectAt(plain, s.value)
	if err != nil {
		return nil, err
	}
	for i, m := range inner.members {
		if m.key != name {
			continue
		}
		from, to := m.start, m.finish
		switch {
		case i+1 < len(inner.members):
			to = inner.members[i+1].start
		case i > 0:
			from = inner.members[i-1].finish
		default:
			from, to = inner.open+1, inner.close
			if strings.TrimSpace(string(text[from:m.start])+string(text[m.finish:to])) != "" {
				from, to = m.start, m.finish // A comment stays.
			}
		}
		return splice(text, from, to, nil), nil
	}
	return text, nil
}

func blank(text []byte) bool { return len(bytes.TrimSpace(text)) == 0 }

func splice(text []byte, from, to int, with []byte) []byte {
	return append(append(bytes.Clone(text[:from]), with...), text[to:]...)
}

// insert adds a member at the end of o, whose own line is indented by outer.
func insert(text []byte, o object, outer, unit, key string, value any) ([]byte, error) {
	body, err := encode(value, outer+unit, unit)
	if err != nil {
		return nil, err
	}
	name, _ := json.Marshal(key)
	line := "\n" + outer + unit + string(name) + ": " + string(body)
	if len(o.members) == 0 {
		at := len(bytes.TrimRight(text[:o.close], " \t\r\n"))
		return splice(text, at, o.close, []byte(line+"\n"+outer)), nil
	}
	last := o.members[len(o.members)-1].finish
	// A comma that was already there closes the last member, whatever comment follows it.
	if at := bytes.IndexByte(uncommented(text)[last:o.close], ','); at >= 0 {
		return splice(text, last+at+1, last+at+1, []byte(line)), nil
	}
	return splice(text, last, last, []byte(","+line)), nil
}

func encode(value any, prefix, unit string) ([]byte, error) {
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	enc.SetIndent(prefix, unit)
	if err := enc.Encode(value); err != nil {
		return nil, err
	}
	return bytes.TrimRight(out.Bytes(), "\n"), nil
}

// indentOf is how far the file indents its first member; two spaces when it doesn't say.
func indentOf(text []byte, root object) string {
	if len(root.members) == 0 {
		return "  "
	}
	line := text[bytes.LastIndexByte(text[:root.members[0].start], '\n')+1 : root.members[0].start]
	if len(line) == 0 || len(bytes.Trim(line, " \t")) != 0 {
		return "  "
	}
	return string(line)
}

// objectAt reads the object that starts at from in text, which is plain JSON.
func objectAt(text []byte, from int) (object, error) {
	dec := json.NewDecoder(bytes.NewReader(text[from:]))
	if t, err := dec.Token(); err != nil || t != json.Delim('{') {
		return object{}, errShape
	}
	o := object{open: from + int(dec.InputOffset()) - 1}
	for dec.More() {
		before := from + int(dec.InputOffset())
		t, err := dec.Token()
		key, ok := t.(string)
		if err != nil || !ok {
			return object{}, errShape
		}
		m := member{key: key, start: before + bytes.IndexByte(text[before:], '"')}
		var raw json.RawMessage
		if dec.Decode(&raw) != nil {
			return object{}, errShape
		}
		m.finish = from + int(dec.InputOffset())
		m.value = m.finish - len(raw)
		o.members = append(o.members, m)
	}
	if _, err := dec.Token(); err != nil {
		return object{}, errShape
	}
	o.close = from + int(dec.InputOffset()) - 1
	return o, nil
}

// withoutComments blanks comments and trailing commas out, so every offset stays true.
func withoutComments(text []byte) []byte {
	out := uncommented(text)
	comma := -1
	eachOutsideStrings(out, func(i int) int {
		switch c := out[i]; {
		case c == ',':
			comma = i
		case c == '}' || c == ']':
			if comma >= 0 {
				out[comma] = ' '
			}
			comma = -1
		case c != ' ' && c != '\t' && c != '\r' && c != '\n':
			comma = -1
		}
		return i + 1
	})
	return out
}

func uncommented(text []byte) []byte {
	out := bytes.Clone(text)
	if bytes.HasPrefix(out, []byte("\xef\xbb\xbf")) {
		copy(out, "   ")
	}
	eachOutsideStrings(out, func(i int) int {
		if out[i] != '/' || i+1 >= len(out) || out[i+1] != '/' && out[i+1] != '*' {
			return i + 1
		}
		end, closing := len(out), "\n"
		if out[i+1] == '*' {
			closing = "*/"
		}
		if at := bytes.Index(out[i+2:], []byte(closing)); at >= 0 {
			end = i + 2 + at
			if closing == "*/" {
				end += 2
			}
		}
		for j := i; j < end; j++ {
			if out[j] != '\n' && out[j] != '\r' {
				out[j] = ' '
			}
		}
		return end
	})
	return out
}

// eachOutsideStrings calls visit at every byte that isn't in a string; it answers where to go on.
func eachOutsideStrings(text []byte, visit func(int) int) {
	for i := 0; i < len(text); {
		if text[i] != '"' {
			i = visit(i)
			continue
		}
		visit(i)
		for i++; i < len(text) && text[i] != '"'; i++ {
			if text[i] == '\\' {
				i++
			}
		}
		i++
	}
}
