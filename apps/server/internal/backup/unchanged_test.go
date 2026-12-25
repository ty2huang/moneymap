package backup

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

func (f *fixture) wantNew(want bool, when string) {
	f.t.Helper()
	f.clock = f.clock.Add(time.Hour)
	isNew, err := f.BackUp(f.t.Context())
	if err != nil {
		f.t.Fatalf("%s: %v", when, err)
	}
	status := f.status()
	if isNew != want || !status.LatestAt.Equal(f.clock) || status.FileAt.Equal(f.clock) != want {
		f.t.Errorf("%s: isNew is %v, with %+v", when, isNew, status)
	}
}

func TestNoNewBackupWhenNothingChanged(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.wantNew(true, "the first")
	f.wantNew(false, "right after")
	f.reopen()
	f.wantNew(false, "after starting again")
	if made := f.list(); len(made) != 1 {
		t.Errorf("got %v", made)
	}
	f.edit()
	f.wantNew(true, "after a change")

	made := f.list()[0].Path
	if _, err := f.SetFolder(t.Context(), ""); err != nil {
		t.Fatal(err)
	}
	f.wantNew(false, "after choosing the same folder again")
	if err := os.Truncate(made, 10); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after the last one was cut short")
	made = f.list()[0].Path
	data, err := os.ReadFile(made)
	if err != nil {
		t.Fatal(err)
	}
	data[len(data)/2] ^= 1
	if err := os.WriteFile(made, data, 0o600); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after the last one was damaged")
	older := f.list()[len(f.list())-1]
	if data, err = os.ReadFile(older.Path); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(f.list()[0].Path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after an older one replaced the last one")
	newer := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock.Add(time.Minute), ""))
	if err := os.WriteFile(newer, data, 0o600); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after another computer added one")
	if err := os.Remove(f.list()[0].Path); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after the last one was deleted")

	if err := f.Restore(t.Context(), f.list()[0].Path, ""); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "after restoring")
	if _, err := f.SetFolder(t.Context(), t.TempDir()); err != nil {
		t.Fatal(err)
	}
	f.wantNew(false, "in another folder, where it was moved to")
}

func TestANewRecoveryKeyNeedsANewBackup(t *testing.T) {
	f, other := setUp(t), setUp(t)
	f.addSample()
	f.wantNew(true, "the first")
	typed, err := parseKey(other.RecoveryKey())
	if err != nil {
		t.Fatal(err)
	}
	if err := f.keys.add(t.Context(), typed); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "with another key")
}

func TestAnUnchangedBackupIsntDueAgainThatDay(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.backUpAndList()
	f.clock = f.clock.AddDate(0, 0, 1)
	if !f.isDue(t.Context()) {
		t.Error("not due a day later")
	}
	f.backUpAndList()
	if f.isDue(t.Context()) {
		t.Error("still due after looking")
	}
}

func TestAMissingDriveIsAProblemAlsoWhenNothingChanged(t *testing.T) {
	f := setUp(t)
	f.addSample()
	drive := filepath.Join(t.TempDir(), "usb")
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	if _, err := f.SetFolder(t.Context(), drive); err != nil {
		t.Fatal(err)
	}
	f.wantNew(true, "the first")
	away := drive + "-away"
	if err := os.Rename(drive, away); err != nil {
		t.Fatal(err)
	}
	wantBackUpProblem(t, f, FolderMissing)

	if err := f.SetSchedule(t.Context(), Schedule{Hour: 1}); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if !f.isDue(t.Context()) {
		t.Error("it doesn't try again")
	}
	if err := os.Rename(away, drive); err != nil {
		t.Fatal(err)
	}
	f.wantNew(false, "with the drive back")
	if f.isDue(t.Context()) || f.status().Problem != nil {
		t.Error("it still has a problem")
	}
}

func TestAClockThatIsPutBackDoesntDeleteTheNewBackup(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.addOldFiles(f.standardFolder(), keep)
	f.clock = f.clock.Add(time.Hour)
	ahead := f.clock.Add(time.Hour)
	asked := 0
	f.now = func() time.Time {
		// It's put back while the backup is being written.
		if asked++; asked == 1 {
			return ahead
		}
		return f.clock
	}
	f.backUpAndList()
	made := f.settings.Latest
	if _, err := os.Stat(filepath.Join(f.standardFolder(), made.File)); err != nil || !made.At.Equal(ahead) {
		t.Errorf("got %+v, %v", made, err)
	}
}

func TestTheNewBackupStaysAmongOnesFromTheSameTime(t *testing.T) {
	f := setUp(t)
	f.addSample()
	for range 3 * keep {
		name := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock, ""))
		if err := os.WriteFile(name, nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	made := f.backUpAndList()
	if _, err := os.Stat(filepath.Join(f.standardFolder(), f.settings.Latest.File)); err != nil || len(made) != keep {
		t.Errorf("%d are left, %v", len(made), err)
	}
}

func TestANewerBackupThatArrivesMeanwhileStays(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.addOldFiles(f.standardFolder(), keep)
	f.clock = f.clock.Add(time.Hour)
	arrived := filepath.Join(f.standardFolder(), fileName(household.ID, f.clock.Add(time.Minute), ""))
	asked := 0
	f.now = func() time.Time {
		if asked++; asked == 1 {
			return f.clock
		}
		if asked == 2 {
			if err := os.WriteFile(arrived, nil, 0o600); err != nil {
				t.Error(err)
			}
		}
		return f.clock.Add(2 * time.Minute)
	}
	made := f.backUpAndList()
	if len(made) != keep || made[0].Path != arrived || !f.settings.Latest.isAt(made[1].Path) {
		t.Errorf("got %+v", made)
	}
}

func TestAnotherHouseholdDuringABackup(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.records.onDescribe = func() {
		f.records.household = &store.Household{ID: "another", Currency: "CAD", TimeZone: "America/Toronto"}
	}
	if _, err := f.BackUp(t.Context()); err == nil {
		t.Error("it says that it worked")
	}
	if status := f.status(); status.Problem != nil || len(f.list()) != 0 {
		t.Errorf("the other household got %+v", status)
	}
	f.records.household = &household
	if status := f.status(); status.Problem == nil || len(f.list()) != 0 {
		t.Errorf("got %+v", status)
	}
}

func TestSettingsFromBeforeUnchangedBackups(t *testing.T) {
	f := setUp(t)
	f.addSample()
	old := `{"schedule": {"hour": 3}, "keyConfirmed": true, "latest": {"householdId": "` + household.ID + `", "at": "2026-06-09T07:00:00Z"}}`
	if err := os.WriteFile(f.settingsPath(), []byte(old), 0o600); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if status := f.status(); status.FileAt.IsZero() || !status.LatestAt.Equal(status.FileAt) || !f.isDue(t.Context()) {
		t.Errorf("got %+v", status)
	}
	f.wantNew(true, "the first with this version")
	f.wantNew(false, "right after")
}

func TestAnEmptyNewComputerMakesNoBackups(t *testing.T) {
	old, replacement := setUp(t), setUp(t)
	old.addSample()
	made := old.backUpAndList()[0]
	folder := t.TempDir()
	old.addOldFiles(folder, 12)
	replacement.setFolder(folder)
	wantBackUpProblem(t, replacement, NothingSaved)
	if status := replacement.status(); status.Problem != nil || replacement.countIn(folder) != 12 {
		t.Errorf("%d are left, with %+v", replacement.countIn(folder), status)
	}
	if err := replacement.Restore(t.Context(), made.Path, old.RecoveryKey()); err != nil {
		t.Fatal(err)
	}
	if left := replacement.list(); len(left) != 12 {
		t.Errorf("%d are left after restoring, or the empty records were kept", len(left))
	}
}

func TestAChangeWhileABackupWaitsCounts(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.isDue(t.Context())
	f.clock = f.clock.AddDate(0, 0, 1)
	if !f.isDue(t.Context()) {
		t.Fatal("not due")
	}
	f.setFolder(t.TempDir())
	if err := f.backUpIfDue(t.Context()); err != nil || len(f.list()) != 0 {
		t.Errorf("got %v, %v", f.list(), err)
	}
}

func TestAnotherHouseholdDoesntInheritAFailure(t *testing.T) {
	f := setUp(t)
	f.addSample()
	drive := filepath.Join(t.TempDir(), "usb")
	if err := os.Mkdir(drive, 0o700); err != nil {
		t.Fatal(err)
	}
	f.setFolder(drive)
	f.backUpAndList()
	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	wantBackUpProblem(t, f, FolderMissing)
	f.records.household = &store.Household{ID: "another", Currency: "CAD", TimeZone: "America/Toronto"}
	for range 2 {
		if status := f.status(); status.Problem != nil || f.isDue(t.Context()) {
			t.Errorf("it has to back up, with %+v", status)
		}
		f.reopen()
	}
	if leftIn := f.setFolder(""); leftIn != "" {
		t.Errorf("some of the other household's are left in %q", leftIn)
	}
}

func TestACopyFromBeforeAnUpdateCountsAfterGoingBack(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.setFolder(t.TempDir())
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.setFolder("")
	f.wantNew(false, "after going back")
	before := f.status().LatestAt
	f.setFolder(t.TempDir())
	if after := f.status().LatestAt; !after.Equal(before) {
		t.Errorf("it was last the same at %v, not %v", after, before)
	}
}

func TestAnEditDuringTheCheckIsBackedUp(t *testing.T) {
	f := setUp(t)
	f.addSample()
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	f.clock = f.clock.Add(time.Hour)
	f.records.onDescribe = f.edit
	if err := f.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	made := f.list()
	if len(made) != 2 || made[0].Reason != BeforeUpdate || f.inspect(made[0].Path, "").Accounts != f.inspect(made[1].Path, "").Accounts+1 {
		t.Errorf("the edit isn't in %v", made)
	}
}

func TestTheNewestIsStillKnownIfThereIsNoTimeToReadIt(t *testing.T) {
	f := setUp(t)
	f.addSample()
	f.backUpAndList()
	ctx, stop := context.WithCancel(t.Context())
	stop()
	want := f.settings.Latest
	if got, _ := f.latestIn(ctx, f.standardFolder(), []known{{nil, true}, {want, true}}); got != want {
		t.Errorf("got %+v", got)
	}
	if got, of := f.latestIn(ctx, f.standardFolder(), []known{{want, false}}); got != nil || of != household.ID {
		t.Errorf("got %+v of %q, which may be another file", got, of)
	}
}

func TestBackupsWithoutFractionsInTheirNames(t *testing.T) {
	want := time.Date(2026, 6, 10, 16, 0, 0, 0, time.UTC)
	at, ok := madeAt("moneymap-"+household.ID+"-20260610T160000Z-UN3U5HKUJ5GHJVLZUTBVVVHTFT.db.gz.age", household.ID)
	if !ok || !at.Equal(want) {
		t.Errorf("got %v, %v", at, ok)
	}
	want = want.Add(1500 * time.Microsecond)
	if at, ok := madeAt(fileName(household.ID, want, ""), household.ID); !ok || !at.Equal(want) {
		t.Errorf("got %v, %v", at, ok)
	}
}

func TestQuickBackupsStopOnceNothingChanges(t *testing.T) {
	f := setUp(t)
	f.addSample()
	for range 5 {
		for _, want := range []bool{true, false} {
			f.clock = f.clock.Add(time.Millisecond)
			if isNew, err := f.BackUp(t.Context()); err != nil || isNew != want {
				t.Errorf("got %v, %v right after the last one, not %v", isNew, err, want)
			}
		}
		f.edit()
	}
}

func TestTheLimitAlsoAppliesWhenNothingChanged(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := t.TempDir()
	f.addOldFiles(folder, 12)
	f.clock = f.clock.Add(time.Hour)
	f.backUpAndList()
	f.setFolder(folder)
	if left := f.countIn(folder); left != 13 {
		t.Errorf("%d are left right after moving", left)
	}
	f.wantNew(false, "after moving")
	if left := f.countIn(folder); left != keep {
		t.Errorf("%d are left", left)
	}
}

func TestBackupsFromTheFutureDontPushOutOthers(t *testing.T) {
	f := setUp(t)
	f.addSample()
	folder := f.standardFolder()
	f.addOldFiles(folder, 3)
	now := f.clock
	f.clock = now.AddDate(2, 0, 0)
	f.addOldFiles(folder, 3)
	f.clock = now
	f.wantNew(true, "with ones from the future")
	made := f.list()
	if len(made) != 7 || !made[0].MadeAt.Equal(f.clock) || !made[4].MadeAt.After(f.clock) {
		t.Errorf("got %v", made)
	}
}
