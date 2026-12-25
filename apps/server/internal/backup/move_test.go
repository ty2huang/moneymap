package backup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"testing/synctest"
	"time"
)

func (f *fixture) setFolder(folder string) (leftIn string) {
	f.t.Helper()
	moved, err := f.SetFolder(f.t.Context(), folder)
	if err != nil {
		f.t.Fatal(err)
	}
	return moved.LeftIn
}

func (f *fixture) countIn(folder string) int {
	f.t.Helper()
	backups, err := list(folder, household.ID, f.clock)
	if err != nil {
		f.t.Fatal(err)
	}
	return len(backups)
}

func TestBackupsMoveToANewFolder(t *testing.T) {
	f := setUp(t)
	f.addSample()
	standard, folder := f.standardFolder(), t.TempDir()
	f.addOldFiles(folder, 12)
	f.backUpAndList()
	f.edit()
	f.clock = f.clock.Add(time.Hour)
	made := f.backUpAndList()
	others := []string{"holiday.jpg", fileName("another", f.clock, "")}
	for _, name := range others {
		if err := os.WriteFile(filepath.Join(standard, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	moved, err := f.SetFolder(t.Context(), folder)
	if err != nil || moved != (Moved{Count: 2}) || f.countIn(standard) != 0 || f.countIn(folder) != 14 {
		t.Errorf("%d are in the new folder, after %+v, %v", f.countIn(folder), moved, err)
	}
	for _, backup := range made {
		info, err := os.Stat(filepath.Join(folder, filepath.Base(backup.Path)))
		if err != nil {
			t.Fatal(err)
		}
		if off := info.ModTime().Sub(backup.MadeAt).Abs(); off > time.Millisecond {
			t.Errorf("the file of one from %v is from %v", backup.MadeAt, info.ModTime())
		}
	}
	for _, name := range others {
		if _, err := os.Stat(filepath.Join(standard, name)); err != nil {
			t.Error(err)
		}
	}
	f.wantNew(false, "after moving")
	f.edit()
	f.wantNew(true, "after a change")
	if left := f.countIn(folder); left != keep {
		t.Errorf("%d are left", left)
	}
	newest := f.list()[0].Path

	if leftIn := f.setFolder(""); leftIn != "" || f.countIn(folder) != 0 || f.countIn(standard) != keep {
		t.Errorf("%d went back, and some left in %q", f.countIn(standard), leftIn)
	}
	if f.inspect(filepath.Join(standard, filepath.Base(newest)), "").Transactions == 0 {
		t.Error("the newest has no records")
	}
}

// blockSettings puts something in the way of the file, so that it can't be saved.
func (f *fixture) blockSettings() {
	f.t.Helper()
	if err := os.RemoveAll(f.settingsPath()); err != nil {
		f.t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(f.settingsPath(), "in the way"), 0o700); err != nil {
		f.t.Fatal(err)
	}
}

func TestSettingsThatCantBeSavedDontAddMoreBackups(t *testing.T) {
	// Skips the wait between tries.
	synctest.Test(t, func(t *testing.T) {
		f := setUp(t)
		f.addSample()
		f.blockSettings()
		for range 3 {
			f.clock = f.clock.Add(time.Hour)
			if _, err := f.BackUp(t.Context()); err == nil {
				t.Error("it says that it worked")
			}
		}
		if made := f.list(); len(made) != 1 {
			t.Errorf("got %d", len(made))
		}
	})
}

func TestAnOlderBackupThatStaysDoesntChangeTheNewest(t *testing.T) {
	f := setUp(t)
	f.addSample()
	older := filepath.Base(f.backUpAndList()[0].Path)
	f.clock = f.clock.Add(time.Hour)
	f.edit()
	f.backUpAndList()
	f.clock = f.clock.AddDate(0, 0, 3)
	f.wantNew(false, "without a change")
	before, folder := f.status(), t.TempDir()
	if err := os.WriteFile(filepath.Join(folder, older), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(folder); leftIn != before.Folder {
		t.Errorf("some are left in %q", leftIn)
	}
	if after := f.status(); !after.LatestAt.Equal(before.LatestAt) || !after.FileAt.Equal(before.FileAt) {
		t.Errorf("got %+v, not %+v", after, before)
	}
	f.wantNew(false, "after moving")
}

func TestBackupsStayIfTheNewFolderCantBeSaved(t *testing.T) {
	// Skips the wait between tries.
	synctest.Test(t, func(t *testing.T) {
		f := setUp(t)
		f.addSample()
		f.backUpAndList()
		standard, folder := f.standardFolder(), t.TempDir()
		f.blockSettings()
		if _, err := f.SetFolder(t.Context(), folder); err == nil {
			t.Error("it says that it worked")
		}
		if status := f.status(); status.Folder != standard || f.countIn(standard) != 1 {
			t.Errorf("%d are left, with %+v", f.countIn(standard), status)
		}
		if f.isFolderDurable {
			t.Error("it doesn't look at the file again")
		}
	})
}

func TestChoosingTheSameFolderMovesNothing(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	f.setFolder(folder)
	f.backUpAndList()
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(folder, link); err != nil {
		t.Skip("this account can't make links:", err)
	}
	for _, path := range []string{folder, link} {
		if leftIn := f.setFolder(path); leftIn != "" || f.countIn(folder) != 1 {
			t.Errorf("%s: %d are left, and some in %q", path, f.countIn(folder), leftIn)
		}
	}
}

func TestBackupsThatCantBeMovedStayWhereTheyAre(t *testing.T) {
	f := setUp(t)
	f.addSample()
	standard, folder := f.standardFolder(), t.TempDir()
	first := f.backUpAndList()[0]
	f.edit()
	f.clock = f.clock.Add(time.Hour)
	second := f.backUpAndList()[0]
	// Another file has the name already.
	if err := os.WriteFile(filepath.Join(folder, filepath.Base(first.Path)), []byte("other"), 0o600); err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(folder); leftIn != standard {
		t.Errorf("some left in %q", leftIn)
	}
	if f.countIn(standard) != 1 || f.inspect(first.Path, "").Transactions == 0 {
		t.Error("the one that couldn't be moved is damaged")
	}
	f.inspect(filepath.Join(folder, filepath.Base(second.Path)), "")
	if got := f.status(); got.Folder != folder || !got.FileAt.Equal(second.MadeAt) {
		t.Errorf("got %+v", got)
	}
}

func TestLeavingAFolderThatIsGone(t *testing.T) {
	f := setUp(t)
	f.addSample()
	drive := filepath.Join(t.TempDir(), "usb")
	choose := func() {
		if err := os.MkdirAll(drive, 0o700); err != nil {
			t.Fatal(err)
		}
		f.setFolder(drive)
	}
	choose()
	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(""); leftIn != "" {
		t.Errorf("some left in %q, which never had any", leftIn)
	}

	if err := os.MkdirAll(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	f.addOldFiles(drive, 1) // which this server can't open
	choose()
	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(""); leftIn != drive {
		t.Errorf("some left in %q", leftIn)
	}

	for _, hasEmptyFolder := range []bool{false, true} {
		choose()
		f.edit()
		f.backUpAndList()
		if err := os.RemoveAll(drive); err != nil {
			t.Fatal(err)
		}
		if hasEmptyFolder {
			if err := os.Mkdir(drive, 0o700); err != nil {
				t.Fatal(err)
			}
		}
		if leftIn := f.setFolder(""); leftIn != drive {
			t.Errorf("some left in %q", leftIn)
		}
	}
}

func TestDeletingStopsAtTheLimit(t *testing.T) {
	f := setUp(t)
	folder := t.TempDir()
	f.addOldFiles(folder, 2)
	ctx, stop := context.WithCancel(t.Context())
	stop()
	backups, err := list(folder, household.ID, f.clock)
	if err != nil {
		t.Fatal(err)
	}
	if deleteAll(ctx, []string{backups[0].Path, backups[1].Path}) || f.countIn(folder) != 2 {
		t.Errorf("%d are left", f.countIn(folder))
	}
}

func TestALinkIsntMoved(t *testing.T) {
	f := setUp(t)
	secret := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secret, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	planted := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock, ""))
	if err := os.Symlink(secret, planted); err != nil {
		t.Skip("this account can't make links:", err)
	}
	folder := t.TempDir()
	if leftIn := f.setFolder(folder); leftIn != f.standardFolder() || f.countIn(folder) != 0 {
		t.Errorf("%d moved, and some left in %q", f.countIn(folder), leftIn)
	}
}

func TestAFolderReachedInTwoWaysIsTheSame(t *testing.T) {
	folder := t.TempDir()
	if isSame, err := leadToSameFolder(folder, folder); !isSame || err != nil {
		t.Errorf("got %v, %v", isSame, err)
	}
	if isSame, err := leadToSameFolder(t.TempDir(), folder); isSame || err != nil {
		t.Errorf("got %v, %v for another folder", isSame, err)
	}
	if left, err := os.ReadDir(folder); err != nil || len(left) > 0 {
		t.Errorf("it left %v, %v", left, err)
	}
}

func TestACopyThatIsAlreadyThereIsUsed(t *testing.T) {
	f := setUp(t)
	f.addSample()
	original, folder := f.backUpAndList()[0].Path, t.TempDir()
	data, err := os.ReadFile(original)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(folder, filepath.Base(original))
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	before, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(folder); leftIn != "" || f.countIn(f.standardFolder()) != 0 {
		t.Errorf("some are left in %q", leftIn)
	}
	// Writing it again would need space for another one.
	if after, err := os.Stat(path); err != nil || !os.SameFile(before, after) {
		t.Errorf("it's another file, %v", err)
	}
	f.wantNew(false, "after moving")
}

func TestAReadOnlyCopyThatIsAlreadyThere(t *testing.T) {
	f := setUp(t)
	f.addSample()
	original, folder := f.backUpAndList()[0].Path, t.TempDir()
	data, err := os.ReadFile(original)
	if err != nil {
		t.Fatal(err)
	}
	path, written := filepath.Join(folder, filepath.Base(original)), f.clock.AddDate(0, -1, 0)
	if err := errors.Join(os.WriteFile(path, data, 0o600), os.Chtimes(path, written, written), os.Chmod(path, 0o400)); err != nil {
		t.Fatal(err)
	}
	if leftIn := f.setFolder(folder); leftIn != "" || f.countIn(f.standardFolder()) != 0 {
		t.Errorf("some are left in %q", leftIn)
	}
	if info, err := os.Stat(path); err != nil || !info.ModTime().Equal(written) {
		t.Errorf("it was written again, %v", err)
	}
}
