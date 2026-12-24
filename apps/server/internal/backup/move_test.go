package backup

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

func (f *fixture) setFolder(folder string) (leftIn string) {
	f.t.Helper()
	leftIn, err := f.SetFolder(f.t.Context(), folder)
	if err != nil {
		f.t.Fatal(err)
	}
	return leftIn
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
	f.backUpAndList()
	others := []string{"holiday.jpg", fileName("another", f.clock)}
	for _, name := range others {
		if err := os.WriteFile(filepath.Join(standard, name), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}

	if leftIn := f.setFolder(folder); leftIn != "" || f.countIn(standard) != 0 || f.countIn(folder) != 14 {
		t.Errorf("%d are in the new folder, and some left in %q", f.countIn(folder), leftIn)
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

func TestBackupsStayIfTheNewFolderCantBeSaved(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.backUpAndList()
	standard, folder := f.standardFolder(), t.TempDir()
	// Something in the way of the file, which works like a full drive.
	settingsFile := f.settingsPath()
	if err := os.Remove(settingsFile); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(settingsFile, "in the way"), 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), folder); err == nil {
		t.Error("it says that it worked")
	}
	if status := f.status(); status.Folder != standard || f.countIn(standard) != 1 {
		t.Errorf("%d are left, with %+v", f.countIn(standard), status)
	}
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

func TestALinkIsntMoved(t *testing.T) {
	f := setUp(t)
	secret := filepath.Join(t.TempDir(), "secret")
	if err := os.WriteFile(secret, []byte("mine"), 0o600); err != nil {
		t.Fatal(err)
	}
	planted := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock))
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
