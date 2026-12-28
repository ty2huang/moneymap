package backup

import (
	"encoding/json"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"filippo.io/age"
)

func (f *fixture) afterDeleting() Leftover {
	f.t.Helper()
	left, err := AfterDeleting(f.t.Context(), f.dataDir, []string{f.dataDir}, []string{household.ID, "another"})
	if err != nil {
		f.t.Fatal(err)
	}
	return left
}

func TestBackupsBesideTheRecordsAreDeletedWithThem(t *testing.T) {
	f := setUp(t)
	if left := f.afterDeleting(); left.Folder != "" || left.Deleted.Err != nil || len(left.Deleted.At) != 0 {
		t.Errorf("without backups: %+v", left)
	}
	f.addSample()
	made := f.backUpAndList()[0].MadeAt
	if left, err := AfterDeleting(t.Context(), f.dataDir, nil, nil); err != nil || !left.Deleted.HasOthers {
		t.Errorf("it doesn't notice backups of a household whose records are gone: %+v, %v", left, err)
	}
	if left := f.afterDeleting(); left.Folder != "" || left.Deleted.HasOthers || len(left.Deleted.At) != 1 || !left.Deleted.At[household.ID].Equal(made) {
		t.Errorf("got %+v, want only a backup from %v", left, made)
	}
}

func TestLinkedStandardBackupsSurviveOnlyOutsideDeletedFolders(t *testing.T) {
	dir, target := t.TempDir(), t.TempDir()
	link := filepath.Join(dir, "backups")
	if runtime.GOOS == "windows" {
		if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, target).CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
	} else if err := os.Symlink(target, link); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(target, fileName(household.ID, time.Now(), BeforeRestore))
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	left, err := AfterDeleting(t.Context(), dir, []string{dir}, []string{household.ID})
	if err != nil || left.LinkedFolder == "" || len(left.Linked.At) != 1 || len(left.Deleted.At) != 0 {
		t.Fatalf("external backups: %+v, %v", left, err)
	}
	left, err = AfterDeleting(t.Context(), dir, []string{dir, target}, []string{household.ID})
	if err != nil || left.LinkedFolder != "" || len(left.Deleted.At) != 1 {
		t.Fatalf("target also being deleted: %+v, %v", left, err)
	}
	if err := os.Rename(target, filepath.Join(t.TempDir(), "offline")); err != nil {
		t.Fatal(err)
	}
	left, err = AfterDeleting(t.Context(), dir, []string{dir}, []string{household.ID})
	if err != nil || left.LinkedFolder != link || left.Linked.Err == nil || len(left.Deleted.At) != 0 {
		t.Fatalf("disconnected drive: %+v, %v", left, err)
	}
}

func TestFutureDatedBackupDoesNotHideALoss(t *testing.T) {
	now := time.Now()
	yesterday, tomorrow := now.Add(-time.Hour), now.Add(time.Hour)
	left := Leftover{checkedAt: now, Kept: Newest{At: map[string]time.Time{"a": tomorrow}},
		Deleted: Newest{At: map[string]time.Time{"a": yesterday, "b": tomorrow}}}
	if got := left.NewestLost(); !got.Equal(yesterday) {
		t.Errorf("got %v, want %v", got, yesterday)
	}
}

func TestBackupsInAChosenFolderAreLeft(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	if _, err := f.SetFolder(t.Context(), folder); err != nil {
		t.Fatal(err)
	}
	// It makes this one beside the records.
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Folder != folder || len(left.Kept.At) != 0 || len(left.Deleted.At) != 1 || left.KeyConfirmed || left.KeysFile != "" {
		t.Errorf("without backups there: %+v", left)
	}
	made := f.backUpAndList()[0].MadeAt
	if err := f.ConfirmKey(t.Context()); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); !left.Kept.At[household.ID].Equal(made) || !left.KeyConfirmed {
		t.Errorf("got %+v, want a backup from %v", left, made)
	}
	// Its drive isn't there, but the folder that it shows up in is.
	if err := os.Remove(filepath.Join(folder, noteName)); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Kept.Err == nil {
		t.Errorf("with an empty folder in its drive's place: %+v", left)
	}
	if err := os.RemoveAll(folder); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Folder != folder || left.Kept.Err == nil || len(left.Deleted.At) != 1 {
		t.Errorf("with its drive gone: %+v", left)
	}
}

func TestOnlySurvivingBackupFilesCountAsKept(t *testing.T) {
	f := setUp(t)
	f.addSample()
	dir := t.TempDir()
	if _, err := f.SetFolder(t.Context(), dir); err != nil {
		t.Fatal(err)
	}
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	files, err := list(filepath.Join(f.dataDir, "backups"), household.ID, time.Now())
	if err != nil || len(files) != 1 {
		t.Fatalf("standard backups: %v, %v", files, err)
	}
	local := files[0]
	if err := os.Mkdir(filepath.Join(dir, fileName(household.ID, local.MadeAt.Add(time.Minute), BeforeRestore)), 0o700); err != nil {
		t.Fatal(err)
	}
	checkLost := func() {
		t.Helper()
		left := f.afterDeleting()
		if left.Kept.Err != nil || len(left.Kept.At) != 0 || left.Kept.HasOthers || !left.NewestLost().Equal(local.MadeAt) {
			t.Fatalf("the last backup would be lost: %+v", left)
		}
	}
	checkLost()
	link := filepath.Join(dir, filepath.Base(local.Path))
	if err := os.Symlink(local.Path, link); err != nil {
		if runtime.GOOS == "windows" {
			t.Skip(err)
		}
		t.Fatal(err)
	}
	checkLost()
	target := filepath.Join(t.TempDir(), "offsite")
	if err := os.Symlink(target, filepath.Join(dir, fileName(household.ID, local.MadeAt.Add(-time.Hour), BeforeUpdate))); err != nil {
		t.Fatal(err)
	}
	checkLost()
	if err := os.WriteFile(target, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	left := f.afterDeleting()
	if !left.Kept.At[household.ID].Equal(local.MadeAt.Add(-time.Hour)) || !left.NewestLost().Equal(local.MadeAt) {
		t.Errorf("an older backup survives: %+v", left)
	}
	alias := filepath.Join(f.dataDir, "alias")
	if err := os.Symlink(filepath.Dir(target), alias); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(alias, filepath.Base(target)), filepath.Join(dir, fileName(household.ID, local.MadeAt.Add(2*time.Minute), BeforeUpdate))); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Kept.Err != nil || len(left.Kept.Unchecked) != 1 ||
		!left.Kept.At[household.ID].Equal(local.MadeAt.Add(-time.Hour)) || !left.NewestLost().Equal(local.MadeAt) {
		t.Errorf("an intermediate link would be removed: %+v", left)
	}
	broken := fileName(household.ID, local.MadeAt.Add(time.Hour), BeforeUpdate)
	if err := os.Symlink(filepath.Join(dir, "missing"), filepath.Join(f.dataDir, "backups", broken)); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.Deleted.Err != nil || len(left.Deleted.Unchecked) != 1 ||
		left.Deleted.Unchecked[0] != broken || !left.NewestLost().Equal(local.MadeAt) {
		t.Errorf("an unchecked link hid a local backup: %+v", left)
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
		if left, err := AfterDeleting(t.Context(), f.dataDir, []string{f.dataDir}, nil); err == nil {
			t.Errorf("%s would be deleted: %+v", folder, left)
		}
	}
}

func TestAChosenFolderIsNotDeletedWithAnotherFolder(t *testing.T) {
	f := setUp(t)
	deleted := t.TempDir()
	if _, err := f.SetFolder(t.Context(), deleted); err != nil {
		t.Fatal(err)
	}
	missing := filepath.Join(t.TempDir(), "missing")
	if left, err := AfterDeleting(t.Context(), f.dataDir, []string{f.dataDir, missing}, nil); err != nil || left.Kept.Err != nil {
		t.Errorf("while it stays: %+v, %v", left, err)
	}
	if left, err := AfterDeleting(t.Context(), f.dataDir, []string{f.dataDir, missing, deleted}, nil); err == nil {
		t.Errorf("it would be deleted: %+v", left)
	}
}

func TestSaysWhenBackupsMayNeedAnOlderKey(t *testing.T) {
	f := setUp(t)
	if left := f.afterDeleting(); left.KeysFile != "" {
		t.Errorf("with one key: %+v", left)
	}
	another, err := age.GenerateHybridIdentity()
	if err != nil {
		t.Fatal(err)
	}
	if err := f.keys.add(t.Context(), another); err != nil {
		t.Fatal(err)
	}
	if left := f.afterDeleting(); left.KeysFile != f.keysPath() {
		t.Errorf("with two keys: %+v", left)
	}
}

func TestNothingIsDeletedWhileItIsUnknownWhereBackupsAre(t *testing.T) {
	f := setUp(t)
	if err := os.WriteFile(f.settingsPath(), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if left, err := AfterDeleting(t.Context(), f.dataDir, []string{f.dataDir}, nil); err == nil {
		t.Errorf("got %+v", left)
	}
}

func TestUnresolvedBackupAliasBlocksDeletion(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a symbolic link loop gives ELOOP on Unix")
	}
	f := setUp(t)
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(link, link); err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(settings{Folder: link})
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.settingsPath(), data, 0o600); err != nil {
		t.Fatal(err)
	}
	_, err = AfterDeleting(t.Context(), f.dataDir, []string{f.dataDir}, nil)
	var pathErr *os.PathError
	if !errors.As(err, &pathErr) || pathErr.Path != link {
		t.Errorf("a backup folder that won't resolve: %v", err)
	}
}
