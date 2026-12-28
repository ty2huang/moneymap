package background

import (
	"context"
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
	if err := unchanged.delete(Folders{Data: link}); err == nil {
		t.Error("it deleted a link and left the records")
	}
	if err := unchanged.delete(Folders{Data: parent}); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(kept); err != nil {
		t.Errorf("it followed a link in the folder: %v", err)
	}
}

func TestRefusesLinkedDesktopDataBeforeDeletingRecords(t *testing.T) {
	cache, data := t.TempDir(), t.TempDir()
	t.Setenv("XDG_CACHE_HOME", cache)
	t.Setenv("XDG_DATA_HOME", data)
	for _, parent := range []string{cache, data} {
		link := filepath.Join(parent, edition.Current.AppID)
		if err := os.Symlink(t.TempDir(), link); err != nil {
			t.Fatal(err)
		}
		records := t.TempDir()
		folders := foldersWith(records, "")
		if err := unchanged.delete(folders); err == nil {
			t.Fatal("a linked desktop folder was accepted")
		}
		if _, err := os.Stat(records); err != nil {
			t.Fatal(err)
		}
		if err := deleteAppFolder(link); err == nil {
			t.Fatal("removing a link was reported as deleting the desktop data")
		}
		if err := os.Remove(link); err != nil {
			t.Fatal(err)
		}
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
	folders := foldersWith(t.TempDir(), "")
	if len(folders.App) != 2 {
		t.Errorf("it says that it deletes %q", folders.App)
	}
	if err := unchanged.delete(folders); err != nil {
		t.Error(err)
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
` + "42 22 8:19 /my\u00a0files /home/jordan/other/drive rw,relatime - ext4 /dev/sdd1 rw\n"
	for folder, want := range map[string]string{
		"/home/jordan/data":          "/home/jordan/data/My drive",
		"/home/jordan/data/My drive": "/home/jordan/data/My drive",
		"/home/jordan/data/backups":  "",
		"/home/jordan/dat":           "",
		"/home/jordan/other":         "/home/jordan/other/drive",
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

func TestOnlyDeletesApprovedDesktopFolders(t *testing.T) {
	cache, data := t.TempDir(), t.TempDir()
	t.Setenv("XDG_CACHE_HOME", cache)
	t.Setenv("XDG_DATA_HOME", data)
	folders := foldersWith(t.TempDir(), "")
	later := filepath.Join(cache, edition.Current.AppID)
	if err := os.Mkdir(later, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := unchanged.delete(folders); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(later); err != nil {
		t.Errorf("an unchecked folder was deleted: %v", err)
	}
}

func TestKeepingTheRecordsPreservesUpdaterFilesThroughALink(t *testing.T) {
	target := t.TempDir()
	folder := filepath.Join(target, "updater")
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "data")
	if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	o := UninstallOptions{CheckUpdater: func(context.Context, string, string) error { return nil }}
	if err := o.removeUpdaterFiles(link, filepath.Join(link, "updater")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(folder); err != nil {
		t.Errorf("uninstall followed a link: %v", err)
	}
	state := filepath.Join(folder, "state.json")
	if err := os.WriteFile(state, []byte(`{"phase":"installing"}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := o.removeUpdaterFiles(link, filepath.Join(link, "updater")); err == nil {
		t.Error("uninstall left an update that would resume on reinstall")
	}
	if _, err := os.Stat(state); err != nil {
		t.Errorf("uninstall discarded an update through a link: %v", err)
	}
}
