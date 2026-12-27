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
	if err := unchanged.delete(link); err == nil {
		t.Error("it deleted a link and left the records")
	}
	if err := unchanged.delete(parent); err != nil {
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
	if folders := foldersWith(t.TempDir()); len(folders.App) != 2 {
		t.Errorf("it says that it deletes %q", folders.App)
	}
	if left, err := deleteAppFolders(); len(left) > 0 || err != nil {
		t.Errorf("couldn't delete %q, %v", left, err)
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

func TestFindsMountsInAFolder(t *testing.T) {
	const mounts = `22 1 8:1 / / rw,relatime shared:1 - ext4 /dev/sda1 rw
40 22 8:17 / /home/jordan/data/My\040drive rw,relatime - ext4 /dev/sdb1 rw
41 22 8:18 / /home/jordan/data-elsewhere rw,relatime - ext4 /dev/sdc1 rw
`
	for folder, want := range map[string]string{
		"/home/jordan/data":          "/home/jordan/data/My drive",
		"/home/jordan/data/My drive": "/home/jordan/data/My drive",
		"/home/jordan/data/backups":  "",
		"/home/jordan/dat":           "",
	} {
		if got := mountIn(folder, mounts); got != want {
			t.Errorf("%s has %q, want %q", folder, got, want)
		}
	}
}

func TestRefusesAFolderWithAMount(t *testing.T) {
	if err := (Folders{Data: "/proc"}).check(); err == nil {
		t.Error("it would delete /proc")
	}
	if err := (Folders{Data: t.TempDir()}).check(); err != nil {
		t.Error(err)
	}
}
