package backup

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
)

func (f *fixture) run() {
	f.t.Helper()
	ctx, stop := context.WithCancel(f.t.Context())
	ended := make(chan error, 1)
	go func() { ended <- f.Run(ctx) }()
	f.t.Cleanup(func() {
		stop()
		if err := <-ended; err != nil {
			f.t.Error(err)
		}
	})
}

func (f *fixture) start(restore string) Task {
	f.t.Helper()
	task := Task{ID: uuid.NewString(), HouseholdID: household.ID, Restore: restore}
	if err := f.Start(task); err != nil {
		f.t.Fatal(err)
	}
	return task
}

func (f *fixture) result() error {
	f.t.Helper()
	for deadline := time.Now().Add(10 * time.Second); time.Now().Before(deadline); time.Sleep(5 * time.Millisecond) {
		if task := f.LatestTask(household.ID); task.IsDone {
			return task.Err
		}
	}
	f.t.Fatal("it's still running")
	return nil
}

func TestAnAppStartsABackupAndRestoresIt(t *testing.T) {
	f := setUp(t)
	f.run()
	f.start("")
	wantProblem(t, f.result(), NothingSaved)
	f.edit()
	f.start("")
	if err := f.result(); err != nil {
		t.Fatal(err)
	}
	earlier := f.list()[0]
	f.start("")
	if err := f.result(); err != nil || !f.LatestTask(household.ID).IsUnchanged || len(f.list()) != 1 {
		t.Errorf("a second backup of the same records: got %v and %v", err, f.list())
	}
	f.edit()

	restore := func(id string, wantChanges uint64) {
		t.Helper()
		f.start(id)
		if err := f.result(); err != nil {
			t.Fatal(err)
		}
		if replaced := f.LatestTask(household.ID).Replaced; replaced == nil || !slices.ContainsFunc(f.list(), func(one Backup) bool {
			return one.ID() == replaced.ID() && one.MadeAt.Equal(replaced.MadeAt) && one.IsBeforeRestore == replaced.IsBeforeRestore
		}) {
			t.Errorf("it says that the replaced records are in %v", replaced)
		}
		if state, err := f.records.State(t.Context(), owner); err != nil || state.Seq != wantChanges {
			t.Errorf("got %v and %v, want records with %d changes", state, err, wantChanges)
		}
	}
	restore(earlier.ID(), 1)
	made := f.list()
	replaced := slices.IndexFunc(made, func(one Backup) bool { return one.IsBeforeRestore })
	if len(made) != 2 || replaced < 0 || made[1-replaced].IsBeforeRestore {
		t.Fatalf("the backup of what was replaced can't be told apart: %v", made)
	}
	restore(made[replaced].ID(), 2)
}

func TestATaskOnlyRestoresBackupsInTheBackupFolders(t *testing.T) {
	f := setUp(t)
	f.edit()
	made := f.backUpAndList()[0]
	outside := filepath.Join(t.TempDir(), "elsewhere"+extension)
	data, err := os.ReadFile(made.Path)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(outside, data, 0o600); err != nil {
		t.Fatal(err)
	}
	f.run()
	for _, id := range []string{outside, made.Path, "../backups/" + made.ID(), ".", "missing"} {
		f.start(id)
		wantProblem(t, f.result(), BackupMissing)
	}
}

func TestOneTaskRunsAtATime(t *testing.T) {
	f := setUp(t)
	f.edit()
	first := f.start("")
	if err := f.Start(first); err != nil {
		t.Errorf("starting the same one again: %v", err)
	}
	another := Task{ID: uuid.NewString(), HouseholdID: household.ID}
	if err := f.Start(another); !errors.Is(err, ErrBusy) {
		t.Errorf("got %v for a second one", err)
	}
	f.run()
	if err := f.result(); err != nil {
		t.Fatal(err)
	}
	if err := f.Start(first); err != nil {
		t.Fatal(err)
	}
	if made := f.list(); len(made) != 1 {
		t.Errorf("made %d backups, want 1", len(made))
	}
	if err := f.Start(another); err != nil {
		t.Error(err)
	}
}

func TestATaskIsOnlyForItsHousehold(t *testing.T) {
	f := setUp(t)
	f.edit()
	f.run()
	const other = "7c1d2c1c-3f0b-4d55-8a0a-2f1b8f1e9a22"
	if err := f.Start(Task{ID: uuid.NewString(), HouseholdID: other}); err != nil {
		t.Fatal(err)
	}
	if task := f.LatestTask(household.ID); task != nil {
		t.Errorf("another household can see %v", task)
	}
	for f.LatestTask(other) != nil && !f.LatestTask(other).IsDone {
		time.Sleep(5 * time.Millisecond)
	}
	if made := f.list(); len(made) != 0 {
		t.Errorf("backed up %v", made)
	}
}

func TestListingSaysWhenTheChosenFolderIsMissing(t *testing.T) {
	f := setUp(t)
	f.edit()
	folder := filepath.Join(t.TempDir(), "usb")
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := f.BackUpHere(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), folder); err != nil {
		t.Fatal(err)
	}
	f.backUpAndList()
	if _, isWhole, err := f.ListFor(t.Context(), household.ID); err != nil || !isWhole {
		t.Errorf("got whole = %v, %v", isWhole, err)
	}
	if err := os.RemoveAll(folder); err != nil {
		t.Fatal(err)
	}
	if made, isWhole, err := f.ListFor(t.Context(), household.ID); err != nil || isWhole || len(made) != 0 {
		t.Errorf("without the folder, got %v, whole = %v, %v", made, isWhole, err)
	}
	// As when its drive isn't connected.
	if err := os.Mkdir(folder, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, isWhole, err := f.ListFor(t.Context(), household.ID); err != nil || isWhole {
		t.Errorf("with an empty folder in its place, got whole = %v, %v", isWhole, err)
	}
}

func TestABackupInBothFoldersIsListedOnce(t *testing.T) {
	f := setUp(t)
	f.edit()
	made := f.backUpAndList()[0]
	data, err := os.ReadFile(made.Path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(made.Path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	if listed := f.list(); len(listed) != 1 {
		t.Errorf("got %v", listed)
	}
}

func TestATaskLetsNothingElseRunOnceItIsTaken(t *testing.T) {
	f := setUp(t)
	f.edit()
	made := f.backUpAndList()[0]
	f.Hold()
	f.run()
	f.start(made.ID())
	time.Sleep(50 * time.Millisecond) // until Run waits
	isDone, stopped := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(stopped)
		if err := f.Backups.start(t.Context()); err != nil {
			t.Error(err)
			return
		}
		<-isDone
		f.finish()
	}()
	time.Sleep(50 * time.Millisecond)
	f.Release()
	err := f.result()
	close(isDone)
	<-stopped
	if err != nil {
		t.Error(err)
	}
}

func TestRestoringOnAnUntouchedServerCantBeUndone(t *testing.T) {
	old, replacement := setUp(t), setUp(t)
	old.edit()
	folder := t.TempDir()
	old.setFolder(folder)
	made := old.backUpAndList()[0]
	if err := os.WriteFile(filepath.Join(replacement.dataDir, "recovery-keys.txt"), []byte(old.RecoveryKey()+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	replacement.reopen()
	replacement.setFolder(folder)
	replacement.run()
	replacement.start(made.ID())
	if err := replacement.result(); err != nil || replacement.LatestTask(household.ID).Replaced != nil {
		t.Errorf("got %v and %v", err, replacement.LatestTask(household.ID))
	}
}

func TestATaskThatWaitedTooLongNeverRuns(t *testing.T) {
	f := setUp(t)
	f.startWithin = time.Millisecond
	f.start("")
	if err := f.result(); !errors.Is(err, ErrBusy) {
		t.Errorf("got %v", err)
	}
	f.run()
	f.startWithin = startWithin
	f.start("missing")
	wantProblem(t, f.result(), BackupMissing)
	if made := f.list(); len(made) != 0 {
		t.Errorf("made %v", made)
	}
}
