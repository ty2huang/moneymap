package background

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

var unchanged = DeleteData{Recheck: func(Folders) error { return nil }}

func TestDeletesTheDataFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	if err := os.MkdirAll(filepath.Join(dir, "backups"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "household.db"), nil, 0o400); err != nil {
		t.Fatal(err)
	}
	// From a try that was cut off.
	if err := os.Mkdir(dir+".deleting", 0o700); err != nil {
		t.Fatal(err)
	}
	if left := Undeleted(dir); left != dir+".deleting" {
		t.Errorf("it doesn't notice what's left: %q", left)
	}
	// Again, because someone tries again after a problem.
	for range 2 {
		if err := unchanged.delete(dir); err != nil {
			t.Fatal(err)
		}
		if _, err := os.Lstat(dir); !os.IsNotExist(err) {
			t.Fatalf("it's still there: %v", err)
		}
	}
	if left := Undeleted(dir); left != "" {
		t.Errorf("%s is still there", left)
	}
	entries, err := os.ReadDir(filepath.Dir(dir))
	if err != nil || len(entries) > 0 {
		t.Errorf("left %v, %v", entries, err)
	}
}

func TestDeletesNothingThatChanged(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	for _, folder := range []string{dir, dir + ".deleting"} {
		if err := os.Mkdir(folder, 0o700); err != nil {
			t.Fatal(err)
		}
	}
	changed := errors.New("changed")
	if err := (DeleteData{Recheck: func(Folders) error { return changed }}).delete(dir); !errors.Is(err, changed) {
		t.Errorf("got %v", err)
	}
	for _, folder := range []string{dir, dir + ".deleting"} {
		if _, err := os.Stat(folder); err != nil {
			t.Error(err)
		}
	}
}
