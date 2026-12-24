package backup

import (
	"os"
	"path/filepath"
	"testing"
)

func syncFolder(t *testing.T, folder string) {
	t.Helper()
	if err := os.Mkdir(filepath.Join(folder, ".dropbox.cache"), 0o700); err != nil {
		t.Fatal(err)
	}
}

func TestLinksToASyncedFolder(t *testing.T) {
	synced, other := t.TempDir(), t.TempDir()
	syncFolder(t, synced)
	into, outOf := filepath.Join(other, "link"), filepath.Join(synced, "link")
	for link, target := range map[string]string{into: synced, outOf: other} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	if !isKnownToSync(into) || isKnownToSync(outOf) {
		t.Errorf("got %v for a link into it and %v for one out of it", isKnownToSync(into), isKnownToSync(outOf))
	}
}
