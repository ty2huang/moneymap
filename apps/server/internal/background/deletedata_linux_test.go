package background

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

func TestDeletingTheDataStaysInItsFolder(t *testing.T) {
	parent, target := t.TempDir(), t.TempDir()
	kept := filepath.Join(target, "backup")
	if err := os.WriteFile(kept, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(parent, "link")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	if err := unused.delete(link); err == nil {
		t.Error("it deleted a link and left the records")
	}
	if err := unused.delete(parent); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(kept); err != nil {
		t.Errorf("it followed a link in the folder: %v", err)
	}
}

func TestDeletesOnlyThisEditionsAppFolders(t *testing.T) {
	cache, data := t.TempDir(), t.TempDir()
	t.Setenv("XDG_CACHE_HOME", cache)
	t.Setenv("XDG_DATA_HOME", data)
	for _, parent := range []string{cache, data} {
		for _, name := range []string{edition.Real.AppID, edition.Staging.AppID} {
			if err := os.MkdirAll(filepath.Join(parent, name, "WebKitCache"), 0o700); err != nil {
				t.Fatal(err)
			}
		}
	}
	if left := deleteAppFolders(); len(left) > 0 {
		t.Errorf("couldn't delete %q", left)
	}
	for _, parent := range []string{cache, data} {
		entries, err := os.ReadDir(parent)
		if err != nil {
			t.Fatal(err)
		}
		if len(entries) != 1 || entries[0].Name() != edition.Staging.AppID {
			t.Errorf("%s has %v", parent, entries)
		}
	}
}
