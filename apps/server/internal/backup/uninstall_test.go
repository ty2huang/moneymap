package backup

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
)

func (f *fixture) afterDeleting() Leftover {
	f.t.Helper()
	left, err := AfterDeleting(f.t.Context(), f.dataDir, []string{household.ID, "another"})
	if err != nil {
		f.t.Fatal(err)
	}
	return left
}

func TestBackupsBesideTheRecordsAreDeletedWithThem(t *testing.T) {
	f := setUp(t)
	if left := f.afterDeleting(); left.Folder != "" || left.FolderErr != nil || len(left.Newest) != 0 {
		t.Errorf("without backups: %+v", left)
	}
	f.addSample()
	made := f.backUpAndList()[0].MadeAt
	if left := f.afterDeleting(); left.Folder != "" || len(left.Newest) != 1 || !left.Newest[household.ID].Equal(made) {
		t.Errorf("got %+v, want only a backup from %v", left, made)
	}
}

func TestBackupsInAChosenFolderAreLeft(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	if _, err := f.SetFolder(t.Context(), folder); err != nil {
		t.Fatal(err)
	}
	// One beside the records doesn't count, because it's deleted.
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Folder != folder || len(left.Newest) != 0 || left.KeyConfirmed {
		t.Errorf("without backups there: %+v", left)
	}
	made := f.backUpAndList()[0].MadeAt
	if err := f.ConfirmKey(t.Context()); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); !left.Newest[household.ID].Equal(made) || !left.KeyConfirmed {
		t.Errorf("got %+v, want a backup from %v", left, made)
	}
	// Its drive isn't there, but the folder that it shows up in is.
	if err := os.Remove(filepath.Join(folder, noteName)); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.FolderErr == nil {
		t.Errorf("with an empty folder in its drive's place: %+v", left)
	}
	if err := os.RemoveAll(folder); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Folder != folder || left.FolderErr == nil {
		t.Errorf("with its drive gone: %+v", left)
	}
}

func TestAChosenFolderIsNotDeletedWithTheRecords(t *testing.T) {
	f := setUp(t)
	inside := filepath.Join(f.dataDir, "mine")
	if err := os.Mkdir(inside, 0o700); err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "link")
	if runtime.GOOS == "windows" {
		// Unlike other links, everyone may make this kind.
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, inside).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	} else if err := os.Symlink(inside, link); err != nil {
		t.Fatal(err)
	}
	for _, folder := range []string{inside, link} {
		if _, err := f.SetFolder(t.Context(), folder); err != nil {
			t.Fatal(err)
		}
		if left, err := AfterDeleting(t.Context(), f.dataDir, nil); err == nil {
			t.Errorf("%s would be deleted: %+v", folder, left)
		}
	}
}

func TestNothingIsDeletedWhileItIsUnknownWhereBackupsAre(t *testing.T) {
	f := setUp(t)
	if err := os.WriteFile(f.settingsPath(), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if left, err := AfterDeleting(t.Context(), f.dataDir, nil); err == nil {
		t.Errorf("got %+v", left)
	}
}
