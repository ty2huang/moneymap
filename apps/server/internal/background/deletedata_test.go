package background

import (
	"context"
	"errors"
	"net"
	"os"
	"path/filepath"
	"testing"
)

func TestKeepingBackupsCancelsThePendingUpdate(t *testing.T) {
	data, folder := t.TempDir(), t.TempDir()
	if err := os.Mkdir(UpdateInbox(data), 0o700); err != nil {
		t.Fatal(err)
	}
	state, request := filepath.Join(folder, "state.json"), filepath.Join(UpdateInbox(data), "request.json")
	backup := filepath.Join(folder, "backup")
	for _, file := range []string{state, backup} {
		if err := os.WriteFile(file, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(request, []byte(`{"id":"20d9b470-5178-42fa-a796-1c07e1a3aa56"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	o := UninstallOptions{CheckUpdater: func(context.Context, string, string) error { return errors.New("chosen folder") }}
	if err := o.removeUpdaterFiles(data, folder); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{state, request} {
		if _, err := os.Stat(file); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("still pending: %s, %v", file, err)
		}
	}
	if _, err := os.Stat(backup); err != nil {
		t.Fatal(err)
	}
}

var unchanged = DeleteData{
	Listen:  func(string) (net.Listener, error) { return &reservation{close: func() {}}, nil },
	Recheck: func(Folders) error { return nil },
}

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
		if err := unchanged.delete(Folders{Data: dir}); err != nil {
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
	d := unchanged
	d.Recheck = func(Folders) error { return changed }
	if err := d.delete(Folders{Data: dir}); !errors.Is(err, changed) {
		t.Errorf("got %v", err)
	}
	for _, folder := range []string{dir, dir + ".deleting"} {
		if _, err := os.Stat(folder); err != nil {
			t.Error(err)
		}
	}
}

func TestReservesTheDataFolderUntilRename(t *testing.T) {
	dir := t.TempDir()
	d := unchanged
	var closed bool
	d.Listen = func(folder string) (net.Listener, error) {
		if folder != dir {
			t.Errorf("reserved %s instead of %s", folder, dir)
		}
		return &reservation{close: func() {
			closed = true
			if _, err := os.Stat(dir); !errors.Is(err, os.ErrNotExist) {
				t.Errorf("released the data folder before renaming it: %v", err)
			}
		}}, nil
	}
	if err := d.delete(Folders{Data: dir}); err != nil {
		t.Fatal(err)
	}
	if !closed {
		t.Error("the data folder was never released")
	}
}

type reservation struct {
	net.Listener
	close func()
}

func (r *reservation) Close() error {
	r.close()
	return nil
}
