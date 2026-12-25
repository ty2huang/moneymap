//go:build unix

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
