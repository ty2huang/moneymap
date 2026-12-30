package backup

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"golang.org/x/sys/unix"
)

func TestLinksToASyncedFolder(t *testing.T) {
	synced, other := t.TempDir(), t.TempDir()
	syncFolder(t, synced)
	into, outOf := filepath.Join(other, "link"), filepath.Join(synced, "link")
	for link, target := range map[string]string{into: synced, outOf: other} {
		if err := os.Symlink(target, link); err != nil {
			t.Fatal(err)
		}
	}
	if !isKnownToSync(into) || isKnownToSync(outOf) {
		t.Errorf("got %v for a link into it and %v for one out of it", isKnownToSync(into), isKnownToSync(outOf))
	}
}

func TestAPipeDoesntStopAMove(t *testing.T) {
	f := setUp(t)
	if err := unix.Mkfifo(filepath.Join(f.standardFolder(), fileName(household.ID, f.clock, "")), 0o600); err != nil {
		t.Fatal(err)
	}
	folder := t.TempDir()
	if leftIn := f.setFolder(folder); leftIn != f.standardFolder() || f.countIn(folder) != 0 {
		t.Errorf("some left in %q", leftIn)
	}
}

func TestAPipeDoesntHoldUpARestore(t *testing.T) {
	f := setUp(t)
	name := fileName(household.ID, f.clock, "")
	if err := unix.Mkfifo(filepath.Join(f.standardFolder(), name), 0o600); err != nil {
		t.Fatal(err)
	}
	f.run()
	f.start(name)
	wantProblem(t, f.result(), Damaged)
}

func TestAnOldFolderThatCantBeChanged(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	old, folder := t.TempDir(), t.TempDir()
	f.setFolder(old)
	f.addOldFiles(old, 3)
	if err := os.Chmod(old, 0o500); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(old, 0o700) }()
	if leftIn := f.setFolder(folder); leftIn != old || f.countIn(old) != 3 || f.countIn(folder) != 3 {
		t.Errorf("%d are left in %q, and %d copied", f.countIn(old), leftIn, f.countIn(folder))
	}
}

func TestReusingAStageRequiresSyncingItsDirectory(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.addSample()
	ctx := t.Context()
	snapshot := filepath.Join(f.dataDir, "arrival.db")
	if err := f.records.Snapshot(ctx, snapshot); err != nil {
		t.Fatal(err)
	}
	stage := snapshot + ".backup"
	if err := f.StageArrival(ctx, household.ID, snapshot, stage); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(stage, 0o300); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(stage, 0o700) }()
	if err := f.StageArrival(ctx, household.ID, snapshot, stage); !errors.Is(err, os.ErrPermission) {
		t.Fatalf("expected a directory sync failure, got %v", err)
	}
	if err := os.Chmod(stage, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(filepath.Join(stage, "backup.json"), 0o400); err != nil {
		t.Fatal(err)
	}
	id := uuid.NewString()
	if err := f.CommitArrival(ctx, household.ID, id, snapshot, stage); err != nil {
		t.Fatal(err)
	}
	f.PublishArrival(ctx, id)
	if files := f.list(); len(files) != 1 || f.status().Problem != nil {
		t.Fatalf("lost the staged backup after confirmation: %v, %v", files, f.status().Problem)
	}
}

func TestStageBecomesReadableAfterTheHouseholdLeaves(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	for _, confirmed := range []bool{true, false} {
		name := "cancelled"
		if confirmed {
			name = "confirmed"
		}
		t.Run(name, func(t *testing.T) {
			f := setUp(t)
			f.edit()
			ctx := t.Context()
			id := uuid.NewString()
			snapshot := filepath.Join(f.dataDir, "arrival.db")
			stage := snapshot + ".backup"
			if err := f.records.Snapshot(ctx, snapshot); err != nil {
				t.Fatal(err)
			}
			if err := f.StageArrival(ctx, household.ID, snapshot, stage); err != nil {
				t.Fatal(err)
			}
			if err := os.Chmod(stage, 0o000); err != nil {
				t.Fatal(err)
			}
			defer func() { _ = os.Chmod(stage, 0o700) }()
			if confirmed {
				if err := f.CommitArrival(ctx, household.ID, id, snapshot, stage); err != nil {
					t.Fatal(err)
				}
			}
			f.records.household = nil
			f.reopen()
			if !f.RetainArrival(household.ID, id, stage, false) {
				t.Fatal("discarded a stage before it could be checked")
			}
			if err := os.Chmod(stage, 0o500); err != nil {
				t.Fatal(err)
			}
			if confirmed {
				if err := os.Chmod(f.fallbackPath(), 0o000); err != nil {
					t.Fatal(err)
				}
				f.reopen()
				if !f.RetainArrival(household.ID, id, stage, false) {
					t.Fatal("discarded a stage before its fallback could be checked")
				}
				if err := os.Chmod(f.fallbackPath(), 0o600); err != nil {
					t.Fatal(err)
				}
				f.reopen()
				if !f.RetainArrival(household.ID, id, stage, false) {
					t.Fatal("ignored the saved confirmation after the household left")
				}
			} else if err := f.retryArrival(ctx); !errors.Is(err, os.ErrPermission) {
				t.Fatalf("expected cleanup to fail until writable, got %v", err)
			}
			if err := os.Chmod(stage, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := f.retryArrival(ctx); err != nil {
				t.Fatal(err)
			}
			want := 0
			if confirmed {
				want = 1
			}
			if got := f.countIn(f.standardFolder()); got != want {
				t.Fatalf("got %d backups, want %d", got, want)
			}
			if _, err := os.Stat(stage); !errors.Is(err, os.ErrNotExist) || len(f.unreadStages) != 0 {
				t.Fatalf("staged backup still pending: %v", err)
			}
		})
	}
}

func TestUnfinishedStageBecomesReadableAfterFallback(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.edit()
	ctx := t.Context()
	id := uuid.NewString()
	stage := filepath.Join(f.dataDir, "incomplete.backup")
	if err := os.Mkdir(stage, 0o000); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(stage, 0o700) }()
	if err := f.CommitArrival(ctx, household.ID, id, f.records.path, stage); err != nil {
		t.Fatal(err)
	}
	if !f.RetainArrival(household.ID, id, stage, true) {
		t.Fatal("discarded an unreadable stage")
	}
	if err := f.backUpIfDue(ctx); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if !f.RetainArrival(household.ID, id, stage, true) {
		t.Fatal("discarded an unreadable stage after restart")
	}
	if err := os.Chmod(stage, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := f.retryArrival(ctx); err != nil {
		t.Fatal(err)
	}
	if len(f.list()) != 1 || f.status().Problem != nil || f.isDue(ctx) {
		t.Fatalf("unfinished stage still pending: %+v", f.status())
	}
}

func TestPendingBackupsBecomeReadableAfterStartup(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.addSample()
	id := f.commitArrival()
	dir := f.pendingFolder()
	if err := os.Chmod(dir, 0o300); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(dir, 0o700) }()
	f.reopen()
	wantProblem(t, f.status().Problem, FolderNotAllowed)
	f.SetIncomingMove(id)
	if err := f.StageArrival(t.Context(), household.ID, filepath.Join(f.dataDir, "unused.db"), filepath.Join(f.dataDir, "unused.backup")); err != nil {
		t.Fatal(err)
	}
	f.SetIncomingMove("")
	if err := f.retryArrival(t.Context()); !errors.Is(err, os.ErrPermission) {
		t.Fatalf("expected a pending folder error, got %v", err)
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	wantProblem(t, f.status().Problem, FolderNotAllowed)
	if err := f.retryArrival(t.Context()); err != nil {
		t.Fatal(err)
	}
	if files := f.list(); len(files) != 1 || f.status().Problem != nil {
		t.Fatalf("expected one backup after retry, got %v, %v", files, f.status().Problem)
	}
}

func TestPendingMoveWhenTheDataFolderCannotBeListed(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.addSample()
	f.commitArrival()
	if err := os.Chmod(f.dataDir, 0o300); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(f.dataDir, 0o700) }()
	f.reopen()
	if len(f.arrivals) != 1 || f.status().Problem == nil {
		t.Fatal("lost the pending backup after a restart")
	}
}

func TestANewFolderThatAPowerCutCouldUndo(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.addSample()
	f.backUpAndList()
	standard, folder := f.standardFolder(), t.TempDir()
	// Files in it can be replaced, but it can't be opened to make that last.
	if err := os.Chmod(f.dataDir, 0o300); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(f.dataDir, 0o700) }()
	if leftIn := f.setFolder(folder); leftIn != standard || f.countIn(standard) != 1 || f.countIn(folder) != 1 {
		t.Errorf("%d are left in %q, and %d copied", f.countIn(standard), leftIn, f.countIn(folder))
	}
	if used := f.status().Folder; used != folder {
		t.Errorf("it uses %s", used)
	}
	f.clock = f.clock.Add(time.Hour)
	f.edit()
	wantNoBackup := func(when string) {
		t.Helper()
		if _, err := f.BackUp(t.Context()); err == nil || f.status().Problem == nil || f.countIn(folder) != 1 {
			t.Errorf("a backup that could get lost didn't fail %s, and %d are there", when, f.countIn(folder))
		}
	}
	wantNoBackup("after the change")
	f.reopen()
	wantNoBackup("after a restart")
	if err := os.Chmod(f.dataDir, 0o700); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if used := f.status().Folder; used != folder {
		t.Errorf("it uses %s after a restart", used)
	}
	f.wantNew(true, "once the settings can be saved")
	if status := f.status(); status.Problem != nil {
		t.Error(status.Problem)
	}
}

func TestAFolderWhoseChoiceCantBeSavedAgainGetsBackups(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	f.setFolder(folder)
	f.reopen()
	if err := os.Chmod(f.dataDir, 0o500); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(f.dataDir, 0o700) }()
	if _, err := f.BackUp(t.Context()); err == nil || f.countIn(folder) != 1 {
		t.Errorf("%d are there, %v", f.countIn(folder), err)
	}
}

func TestSettingsThatHaveAnotherFolderThanTheServer(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	f.setFolder(folder)
	saved, err := os.ReadFile(f.settingsPath())
	if err != nil {
		t.Fatal(err)
	}
	other := strings.Replace(string(saved), folder, t.TempDir(), 1)
	if err := os.WriteFile(f.settingsPath(), []byte(other), 0o600); err != nil {
		t.Fatal(err)
	}
	// As after an error that can mean either.
	f.isFolderDurable = false
	if err := f.makeFolderDurable(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if used := f.status().Folder; used != folder {
		t.Errorf("it uses %s after a restart", used)
	}
}
