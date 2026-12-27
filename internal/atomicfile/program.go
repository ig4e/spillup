package atomicfile

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// oldSuffix marks a program that was replaced; it stays until nothing runs from it.
const oldSuffix = ".old"

// ReplaceProgram puts staged in path's place, though programs may be running from path. Windows allows a running
// file to be renamed but not removed or overwritten, so the one before is kept at path+".old", and an even older one
// that something still runs from makes way under another name.
func ReplaceProgram(staged, path string) error {
	RemoveOldPrograms(path)
	old := path + oldSuffix
	if _, err := os.Lstat(old); err == nil {
		if err := os.Rename(old, fmt.Sprintf("%s%d", old, time.Now().UnixNano())); err != nil {
			return err
		}
	}
	if err := os.Rename(path, old); errors.Is(err, fs.ErrNotExist) {
		return Rename(staged, path)
	} else if err != nil {
		return err
	}
	if err := Rename(staged, path); err != nil {
		return errors.Join(err, os.Rename(old, path))
	}
	return nil
}

// RemoveOldPrograms deletes the replaced programs nothing runs from any more.
func RemoveOldPrograms(path string) {
	old, _ := filepath.Glob(path + oldSuffix + "*")
	for _, p := range old {
		_ = os.Remove(p)
	}
}
