package fileswap

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

func TestLongPathsForWriteThroughMoves(t *testing.T) {
	dir := t.TempDir()
	for len(dir) < windows.MAX_PATH {
		dir = filepath.Join(dir, strings.Repeat("a", 40))
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	kept := filepath.Join(dir, "household.db.before-update")
	if err := os.WriteFile(kept+".new", []byte("records"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := RenameLocal(t.Context(), kept+".new", kept); err != nil {
		t.Fatal(err)
	}
	if err := RenameLocal(t.Context(), kept, kept+".discarded"); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(kept + ".discarded"); err != nil || string(data) != "records" {
		t.Fatalf("got %q, %v", data, err)
	}
}

func TestExtendedPathsForLocalAndSharedFolders(t *testing.T) {
	long := strings.Repeat(`folder\`, 40) + "file"
	for path, want := range map[string]string{
		`C:\folder\file`:               `C:\folder\file`,
		`C:\` + long:                   `\\?\C:\` + long,
		`\\server\share\` + long:       `\\?\UNC\server\share\` + long,
		`\\?\C:\` + long:               `\\?\C:\` + long,
		`\\?\UNC\server\share\` + long: `\\?\UNC\server\share\` + long,
	} {
		name, err := moveName(path)
		if err != nil {
			t.Fatal(err)
		}
		if got := windows.UTF16PtrToString(name); got != want {
			t.Errorf("got %q, want %q", got, want)
		}
	}
}
