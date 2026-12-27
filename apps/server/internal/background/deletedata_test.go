package background

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

var unused = DeleteData{CheckUnused: func(string) error { return nil }}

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
		if err := unused.delete(dir); err != nil {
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

func TestDeletesNothingWhileAnotherServerUsesIt(t *testing.T) {
	dir := t.TempDir()
	inUse := errors.New("in use")
	if err := (DeleteData{CheckUnused: func(string) error { return inUse }}).delete(dir); !errors.Is(err, inUse) {
		t.Errorf("got %v", err)
	}
	if _, err := os.Stat(dir); err != nil {
		t.Error(err)
	}
}
