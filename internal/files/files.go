// Package files lets the dashboard browse one folder of a machine, take files from it and put files in it. Every
// path is resolved inside that folder by the operating system, so neither ".." nor a link leads out of it.
package files

import (
	"cmp"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"time"
)

// Inbox is where files arrive when nobody picks a folder.
const Inbox = "Downloads"

const maxEntries = 2000

// Entry is one file or folder in a listing.
type Entry struct {
	Name     string    `json:"name"`
	Folder   bool      `json:"folder,omitempty"`
	Size     int64     `json:"size,omitempty"`
	Modified time.Time `json:"modified"`
}

// Listing is a folder, by its slash-separated path from the share's top.
type Listing struct {
	Path    string  `json:"path"`
	Entries []Entry `json:"entries"`
	// More counts what didn't fit in the listing.
	More int `json:"more,omitempty"`
}

type Share struct{ Dir string }

// ErrPrivate guards the folders where programs keep keys, whoever asks.
var ErrPrivate = errors.New("hidden files and app data stay on this machine")

var ErrBadName = errors.New("that isn't a file name this machine can use")

// clean turns a path from the dashboard into one os.Root takes; "" is the top.
func clean(p string) (string, error) {
	p = path.Clean("/" + strings.ReplaceAll(p, `\`, "/"))[1:]
	if p == "" {
		return ".", nil
	}
	local := filepath.FromSlash(p)
	if !filepath.IsLocal(local) {
		return "", ErrBadName
	}
	if slices.ContainsFunc(strings.Split(p, "/"), private) {
		return "", ErrPrivate
	}
	return local, nil
}

// private names hold keys and app data rather than documents: hidden ones, and where Windows and macOS keep theirs.
func private(name string) bool {
	return strings.HasPrefix(name, ".") || strings.EqualFold(name, "AppData") || runtime.GOOS == "darwin" && strings.EqualFold(name, "Library")
}

// List shows a folder, folders first, without hidden files. A missing Inbox shows as empty.
func (s Share) List(p string) (Listing, error) {
	name, err := clean(p)
	if err != nil {
		return Listing{}, err
	}
	root, err := os.OpenRoot(s.Dir)
	if err != nil {
		return Listing{}, err
	}
	defer root.Close()
	out := Listing{Path: filepath.ToSlash(name), Entries: []Entry{}}
	if out.Path == "." {
		out.Path = ""
	}
	dir, err := root.Open(name)
	if errors.Is(err, fs.ErrNotExist) && name == Inbox {
		return out, nil
	}
	if err != nil {
		return Listing{}, err
	}
	defer dir.Close()
	found, err := dir.ReadDir(-1)
	if err != nil {
		return Listing{}, err
	}
	for _, e := range found {
		if private(e.Name()) {
			continue
		}
		// The listing knows each file already. Opening them one by one has a virus scanner look into every one.
		info, err := e.Info()
		if err == nil && info.Mode()&fs.ModeSymlink != 0 {
			info, err = root.Stat(filepath.Join(name, e.Name()))
		}
		if err != nil || !info.IsDir() && !info.Mode().IsRegular() {
			continue
		}
		entry := Entry{Name: e.Name(), Folder: info.IsDir(), Modified: info.ModTime()}
		if !entry.Folder {
			entry.Size = info.Size()
		}
		out.Entries = append(out.Entries, entry)
	}
	slices.SortFunc(out.Entries, func(a, b Entry) int {
		if a.Folder != b.Folder {
			if a.Folder {
				return -1
			}
			return 1
		}
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	if over := len(out.Entries) - maxEntries; over > 0 {
		out.Entries, out.More = out.Entries[:maxEntries], over
	}
	return out, nil
}

// Open gives a file to send; the caller closes it.
func (s Share) Open(p string) (*os.File, fs.FileInfo, error) {
	name, err := clean(p)
	if err != nil {
		return nil, nil, err
	}
	root, err := os.OpenRoot(s.Dir)
	if err != nil {
		return nil, nil, err
	}
	defer root.Close()
	f, err := root.Open(name)
	if err != nil {
		return nil, nil, err
	}
	info, err := f.Stat()
	if err == nil && !info.Mode().IsRegular() {
		err = errors.New("only files can be downloaded")
	}
	if err != nil {
		f.Close()
		return nil, nil, err
	}
	return f, info, nil
}

// Save puts a file in a folder without replacing one: a taken name gets a number. A transfer that breaks off
// leaves nothing behind. It returns the name the file got.
func (s Share) Save(folder, name string, content io.Reader) (string, error) {
	dir, err := clean(folder)
	if err != nil {
		return "", err
	}
	if !usable(name) {
		return "", ErrBadName
	}
	root, err := os.OpenRoot(s.Dir)
	if err != nil {
		return "", err
	}
	defer root.Close()
	if dir == Inbox {
		if err := root.Mkdir(dir, 0o755); err != nil && !errors.Is(err, fs.ErrExist) {
			return "", err
		}
	}
	free, f, err := reserve(root, dir, name)
	if err != nil {
		return "", err
	}
	_, err = io.Copy(f, content)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		_ = root.Remove(filepath.Join(dir, free))
		return "", fmt.Errorf("the transfer broke off: %w", err)
	}
	return free, nil
}

// reserve creates the first free name: "a.txt", "a (2).txt", …
func reserve(root *os.Root, dir, name string) (string, *os.File, error) {
	ext := path.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	if stem == "" {
		stem, ext = name, ""
	}
	for n := 1; n < 1000; n++ {
		try := name
		if n > 1 {
			try = fmt.Sprintf("%s (%d)%s", stem, n, ext)
		}
		f, err := root.OpenFile(filepath.Join(dir, try), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
		if errors.Is(err, fs.ErrExist) {
			continue
		}
		return try, f, err
	}
	return "", nil, fmt.Errorf("too many files called %s already", name)
}

// usable refuses names that are paths, that Windows reads as something else, or that would hide the file.
func usable(name string) bool {
	return name != "" && len(name) <= 255 && !strings.HasPrefix(name, ".") && !strings.ContainsAny(name, "/\\:*?\"<>|\x00") &&
		!strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 }) &&
		strings.TrimRight(name, ". ") == name && filepath.IsLocal(name)
}
