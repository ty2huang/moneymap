package background

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/ty2huang/moneymap/apps/server/internal/edition"
)

func makeFile(t *testing.T, path string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
}

func exists(path string) bool {
	_, err := os.Lstat(path)
	return err == nil
}

func TestDeletingTheDataStaysInItsFolder(t *testing.T) {
	parent, target := t.TempDir(), t.TempDir()
	kept := filepath.Join(target, "backup")
	makeFile(t, kept)
	link := filepath.Join(parent, "link")
	makeLink(t, link, target)
	if err := unused.delete(link); err == nil {
		t.Error("it deleted a link and left the records")
	}
	if err := unused.delete(parent); err != nil {
		t.Error(err)
	}
	if !exists(kept) {
		t.Error("it followed a link in the folder")
	}
}

func TestDeletesOnlyThisEditionsAppFolders(t *testing.T) {
	profile := t.TempDir()
	cache := filepath.Join(profile, "AppData", "Local", edition.Real.Title, "EBWebView", "file")
	note := filepath.Join(profile, "AppData", "Roaming", edition.Real.Title, "tray-hidden")
	staging := filepath.Join(profile, "AppData", "Local", edition.Staging.Title, "EBWebView", "file")
	for _, path := range []string{cache, note, staging} {
		makeFile(t, path)
	}
	if left := deleteAppFoldersIn(profile); len(left) > 0 {
		t.Errorf("couldn't delete %q", left)
	}
	if exists(filepath.Dir(filepath.Dir(cache))) || exists(filepath.Dir(note)) {
		t.Error("the app's folders are still there")
	}
	if !exists(staging) {
		t.Error("it deleted the other edition's folder")
	}
}

func TestDeletingAppFoldersDoesNotLeaveTheProfile(t *testing.T) {
	profile, elsewhere := t.TempDir(), t.TempDir()
	kept := filepath.Join(elsewhere, edition.Current.Title, "file")
	makeFile(t, kept)
	if err := os.Mkdir(filepath.Join(profile, "AppData"), 0o700); err != nil {
		t.Fatal(err)
	}
	makeLink(t, filepath.Join(profile, "AppData", "Local"), elsewhere)
	deleteAppFoldersIn(profile)
	if !exists(kept) {
		t.Error("it deleted through a link")
	}
}

func TestFindsThisPersonsProfile(t *testing.T) {
	folders, err := profileFolders()
	if err != nil {
		t.Fatal(err)
	}
	home, err := os.UserHomeDir()
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(folders, func(folder string) bool {
		a, errA := os.Stat(folder)
		b, errB := os.Stat(home)
		return errA == nil && errB == nil && os.SameFile(a, b)
	}) {
		t.Errorf("%s isn't in %q", home, folders)
	}
}

func TestDeletesAllOrNothing(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	key, records := filepath.Join(dir, "recovery-keys.txt"), filepath.Join(dir, "household.db")
	makeFile(t, key)
	makeFile(t, records)
	open, err := os.Open(records)
	if err != nil {
		t.Fatal(err)
	}
	if err := unused.delete(dir); err == nil {
		t.Error("it deleted a file that's open")
	}
	if !exists(key) || !exists(records) {
		t.Error("it deleted only some of it")
	}
	if err := open.Close(); err != nil {
		t.Fatal(err)
	}
	if err := unused.delete(dir); err != nil || exists(dir) {
		t.Errorf("trying again: %v", err)
	}
}
