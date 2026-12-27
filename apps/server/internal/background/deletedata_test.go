package background

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDeletesTheDataFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	if err := os.MkdirAll(filepath.Join(dir, "backups"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "household.db"), nil, 0o400); err != nil {
		t.Fatal(err)
	}
	// Again, because someone tries again after a problem.
	for range 2 {
		if err := deleteData(dir); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Lstat(dir); !os.IsNotExist(err) {
			t.Fatalf("it's still there: %v", err)
		}
	}
}
