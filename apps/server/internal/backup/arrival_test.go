package backup

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
)

// stage copies the current records, as if a move brought them.
func (f *fixture) stage(moveID string) {
	f.t.Helper()
	snapshot := filepath.Join(f.dataDir, "arrival.db")
	if err := f.records.Snapshot(f.t.Context(), snapshot); err != nil {
		f.t.Fatal(err)
	}
	if err := errors.Join(f.StageArrival(f.t.Context(), household.ID, moveID, snapshot), os.Remove(snapshot)); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) confirm(moveID string) {
	f.t.Helper()
	f.Arrived(f.t.Context(), household.ID, moveID, f.records)
	f.DropArrivals(f.t.Context(), "")
}

func (f *fixture) arrive() (moveID string) {
	f.t.Helper()
	moveID = uuid.NewString()
	f.stage(moveID)
	f.confirm(moveID)
	return moveID
}

func (f *fixture) keep() {
	f.t.Helper()
	if err := f.keepArrivals(f.t.Context()); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) waiting() []string {
	f.t.Helper()
	files, err := filepath.Glob(filepath.Join(f.dataDir, "arriv*moneymap-*"))
	if err != nil {
		f.t.Fatal(err)
	}
	return files
}

func (f *fixture) wantWaiting(want int) {
	f.t.Helper()
	if files := f.waiting(); len(files) != want {
		f.t.Errorf("copies waiting: %v, not %d", files, want)
	}
}

func (f *fixture) readStaged() []byte {
	f.t.Helper()
	files := f.waiting()
	if len(files) != 1 {
		f.t.Fatalf("copies waiting: %v, not 1", files)
	}
	contents, err := os.ReadFile(files[0])
	if err != nil {
		f.t.Fatal(err)
	}
	return contents
}

func TestTheRecordsThatArriveAreBackedUpHere(t *testing.T) {
	f := setUp(t)
	drive := t.TempDir()
	f.setFolder(drive)
	f.edit()
	arrivedAt := f.clock
	f.arrive()
	f.clock = f.clock.Add(time.Hour)
	f.edit()
	f.reopen()
	if !errors.Is(f.status().Problem, ErrBusy) {
		t.Errorf("got %v before the backup", f.status().Problem)
	}
	for range 2 {
		f.keep()
		files := f.list()
		if len(files) != 1 || filepath.Dir(files[0].Path) != f.standardFolder() || !files[0].MadeAt.Equal(arrivedAt) {
			t.Fatalf("got %v", files)
		}
		if accounts := f.inspect(files[0].Path, "").Accounts; accounts != 1 {
			t.Errorf("got %d accounts, not just the one that arrived", accounts)
		}
		if status := f.status(); status.Problem != nil || !status.LatestAt.IsZero() || f.isDue(t.Context()) {
			t.Errorf("got %+v", status)
		}
		f.wantWaiting(0)
		f.reopen()
	}
}

func TestTheFirstBackupCountsAsTheNewest(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.arrive()
	f.keep()
	if status := f.status(); !status.FileAt.Equal(f.clock) {
		t.Errorf("got %+v", status)
	}
	if isNew, err := f.BackUp(t.Context()); err != nil || isNew {
		t.Errorf("backed up the same records again: %v, %v", isNew, err)
	}
}

func TestAMoveWithoutRecordsNeedsNoBackup(t *testing.T) {
	f := setUp(t)
	f.arrive()
	f.wantWaiting(0)
	f.edit()
	f.keep()
	if f.isDue(t.Context()) || f.status().Problem != nil {
		t.Errorf("got %+v", f.status())
	}
}

func TestTheCurrentRecordsAreBackedUpIfTheCopyIsLost(t *testing.T) {
	for name, lose := range map[string]func(f *fixture, path string) error{
		"deleted": func(_ *fixture, path string) error { return os.Remove(path) },
		"damaged": func(_ *fixture, path string) error { return os.Truncate(path, 100) },
		"another key": func(f *fixture, _ string) error {
			f.addOlderServerKey(setUp(f.t).RecoveryKey())
			return nil
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := setUp(t)
			drive := t.TempDir()
			f.setFolder(drive)
			f.edit()
			id := f.arrive()
			if err := lose(f, f.waiting()[0]); err != nil {
				t.Fatal(err)
			}
			f.edit()
			f.keep()
			if !f.isDue(t.Context()) || !errors.Is(f.status().Problem, ErrBusy) {
				t.Fatalf("no backup is due: %+v", f.status())
			}
			if err := f.backUpIfDue(t.Context()); err != nil {
				t.Fatal(err)
			}
			for range 2 {
				if f.countIn(drive) != 1 || f.countIn(f.standardFolder()) != 0 || f.status().Problem != nil || f.isDue(t.Context()) {
					t.Errorf("got %+v", f.status())
				}
				if accounts := f.inspect(f.list()[0].Path, "").Accounts; accounts != 2 {
					t.Errorf("got %d accounts", accounts)
				}
				f.reopen()
				f.confirm(id)
				f.wantWaiting(0)
			}
		})
	}
}

func TestAMoveThatCantBeSavedStillGetsItsBackup(t *testing.T) {
	// Skips the wait between tries.
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(30 * 365 * 24 * time.Hour) // from 2000, because accounts can't start in the future
		f := setUp(t)
		f.edit()
		f.blockSettings()
		id := f.arrive()
		if err := f.keepArrivals(t.Context()); err == nil || f.status().Problem == nil {
			t.Errorf("got %v, and the status has %v", err, f.status().Problem)
		}
		if err := os.RemoveAll(f.settingsPath()); err != nil {
			t.Fatal(err)
		}
		f.edit()
		f.reopen()
		f.confirm(id)
		f.keep()
		if files := f.list(); len(files) != 1 || f.inspect(files[0].Path, "").Accounts != 1 {
			t.Errorf("got %v, not one backup of what arrived", files)
		}
		if f.status().Problem != nil {
			t.Error(f.status().Problem)
		}
	})
}

func TestACopyThatCantBeRenamedIsKept(t *testing.T) {
	// Skips the wait between tries.
	synctest.Test(t, func(t *testing.T) {
		time.Sleep(30 * 365 * 24 * time.Hour) // from 2000, because accounts can't start in the future
		f := setUp(t)
		f.edit()
		id := uuid.NewString()
		f.stage(id)
		inTheWay := strings.Replace(f.waiting()[0], arriving, arrived, 1)
		if err := os.MkdirAll(filepath.Join(inTheWay, "folder"), 0o700); err != nil {
			t.Fatal(err)
		}
		f.confirm(id)
		f.edit()
		f.reopen()
		f.confirm(id)
		if err := f.keepArrivals(t.Context()); err == nil || f.status().Problem == nil {
			t.Errorf("got %v, and the status has %v", err, f.status().Problem)
		}
		if err := os.RemoveAll(inTheWay); err != nil {
			t.Fatal(err)
		}
		f.keep()
		if files := f.list(); len(files) != 1 || f.inspect(files[0].Path, "").Accounts != 1 {
			t.Errorf("got %v, not one backup of what arrived", files)
		}
		f.wantWaiting(0)
	})
}

func TestABlockedStandardFolderDoesntStopScheduledBackups(t *testing.T) {
	ctx := t.Context()
	f := setUp(t)
	f.edit()
	drive := t.TempDir()
	f.setFolder(drive)
	f.arrive()
	local := f.standardFolder()
	if err := errors.Join(os.Remove(local), os.WriteFile(local, nil, 0o600)); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	wantProblem(t, f.keepArrivals(ctx), FolderMissing)
	if f.isDue(ctx) {
		t.Error("a scheduled backup is due at once")
	}
	f.clock = f.clock.Add(24 * time.Hour)
	if err := f.backUpIfDue(ctx); err != nil {
		t.Fatal(err)
	}
	if f.countIn(drive) != 1 {
		t.Error("the scheduled backup is missing")
	}
	wantProblem(t, f.status().Problem, FolderMissing)
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	f.keep()
	if f.countIn(local) != 1 || f.status().Problem != nil {
		t.Errorf("got %+v once the folder is back", f.status())
	}
}

func TestTheFirstBackupIsKeptAfterTheHouseholdLeaves(t *testing.T) {
	for name, canSave := range map[string]bool{"saved": true, "not saved": false} {
		t.Run(name, func(t *testing.T) {
			// Skips the wait between tries.
			synctest.Test(t, func(t *testing.T) {
				time.Sleep(30 * 365 * 24 * time.Hour) // from 2000, because accounts can't start in the future
				f := setUp(t)
				f.edit()
				if !canSave {
					f.blockSettings()
				}
				f.arrive()
				if !canSave {
					if err := os.RemoveAll(f.settingsPath()); err != nil {
						t.Fatal(err)
					}
				}
				f.records.household = nil
				f.reopen()
				f.DropArrivals(t.Context(), "")
				f.keep()
				if f.countIn(f.standardFolder()) != 1 || f.settings.Latest != nil {
					t.Errorf("got %+v", f.settings)
				}
				f.wantWaiting(0)
			})
		})
	}
}

func TestEveryMoveGetsItsBackupOnceTheFolderIsBack(t *testing.T) {
	f := setUp(t)
	local := f.standardFolder()
	if err := errors.Join(os.Remove(local), os.WriteFile(local, nil, 0o600)); err != nil {
		t.Fatal(err)
	}
	f.edit()
	f.arrive()
	wantProblem(t, f.keepArrivals(t.Context()), FolderMissing)
	f.clock = f.clock.Add(time.Hour)
	f.edit()
	f.arrive()
	f.reopen()
	wantProblem(t, f.keepArrivals(t.Context()), FolderMissing)
	f.wantWaiting(2)
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	f.keep()
	f.wantWaiting(0)
	files := f.list()
	if len(files) != 2 || f.inspect(files[0].Path, "").Accounts != 2 || f.inspect(files[1].Path, "").Accounts != 1 {
		t.Errorf("got %v", files)
	}
	if status := f.status(); status.Problem != nil || !status.FileAt.Equal(f.clock) || f.isDue(t.Context()) {
		t.Errorf("got %+v", status)
	}
}

func TestOnlyAConfirmedMoveGetsABackup(t *testing.T) {
	f := setUp(t)
	f.edit()
	id := uuid.NewString()
	// A power cut can leave this.
	left := filepath.Join(f.dataDir, arriving+arrivalName(household.ID, id, f.clock)+partialExtension)
	if err := os.WriteFile(left, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	f.stage(id)
	staged := f.readStaged()
	f.stage(id)
	if !bytes.Equal(f.readStaged(), staged) {
		t.Error("copied the same records twice")
	}
	f.keep()
	f.reopen()
	f.DropArrivals(t.Context(), id)
	f.stage(id)
	if !bytes.Equal(f.readStaged(), staged) {
		t.Error("a restart replaced the copy")
	}
	f.reopen()
	cancelled, cancel := context.WithCancel(t.Context())
	cancel()
	if err := f.StageArrival(cancelled, household.ID, id, filepath.Join(f.dataDir, "household.db")); err == nil {
		t.Error("checked the copy after it was cancelled")
	}
	if !bytes.Equal(f.readStaged(), staged) {
		t.Error("cancelling replaced the copy")
	}
	if err := os.Truncate(f.waiting()[0], 100); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	f.stage(id)
	if len(f.readStaged()) <= 100 {
		t.Error("a restart kept a damaged copy")
	}
	f.keep()
	f.wantWaiting(1)
	if f.countIn(f.standardFolder()) != 0 || f.status().Problem != nil {
		t.Errorf("got %+v before the move is confirmed", f.status())
	}
	f.DropArrivals(t.Context(), "")
	f.wantWaiting(0)
	f.stage(id)
	f.wantWaiting(1)
}

func TestScheduledBackupsAreListedWhenLocalBackupsAreBlocked(t *testing.T) {
	f := setUp(t)
	drive := t.TempDir()
	f.setFolder(drive)
	f.edit()
	file := f.backUpAndList()[0]
	local := f.standardFolder()
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	if files, whole, err := f.ListFor(t.Context(), household.ID); err != nil || !whole || len(files) != 1 {
		t.Fatalf("missing empty local folder: %v, whole=%v, %v", files, whole, err)
	}
	if err := os.Rename(drive, drive+".away"); err != nil {
		t.Fatal(err)
	}
	if _, whole, err := f.ListFor(t.Context(), household.ID); err != nil || whole {
		t.Fatalf("missing drive: whole=%v, %v", whole, err)
	}
	if err := os.Rename(drive+".away", drive); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(local, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	files, whole, err := f.ListFor(t.Context(), household.ID)
	if err != nil || whole || len(files) != 1 || files[0].ID() != file.ID() {
		t.Fatalf("got %v, whole=%v, %v", files, whole, err)
	}
	if contents := f.inspect(files[0].Path, ""); contents.Accounts != 1 {
		t.Fatalf("got %+v", contents)
	}
}
