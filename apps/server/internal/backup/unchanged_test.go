package backup

import (
	"os"
	"path/filepath"
	"testing"
	"time"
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

func TestAFailedBackupOfEmptyRecordsIsTriedAgain(t *testing.T) {
	f := setUp(t)
	drive := t.TempDir()
	if _, err := f.SetFolder(t.Context(), drive); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(drive); err != nil {
		t.Fatal(err)
	}
	wantBackUpProblem(t, f, FolderMissing)
	if !f.isDue(t.Context()) {
		t.Error("it doesn't try again")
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
		if asked++; asked <= 2 {
			return ahead
		}
		return f.clock
	}
	f.backUpAndList()
	if !f.settings.Latest.At.Equal(ahead) || !f.settings.Latest.opensIn(t.Context(), f.standardFolder(), f.keys.current()) {
		t.Errorf("got %+v, which may be gone", f.settings.Latest)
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

func TestAnEmptyNewComputerDeletesNoBackups(t *testing.T) {
	old, replacement := setUp(t), setUp(t)
	old.addSample()
	made := old.backUpAndList()[0]
	folder := t.TempDir()
	replacement.clock = replacement.clock.AddDate(1, 0, 0)
	old.addOldFiles(folder, 10)
	if _, err := replacement.SetFolder(t.Context(), folder); err != nil {
		t.Fatal(err)
	}
	replacement.wantNew(true, "of the empty records")
	if left := replacement.list(); len(left) != 11 {
		t.Errorf("%d are left", len(left))
	}
	if err := replacement.Restore(t.Context(), made.Path, old.RecoveryKey()); err != nil {
		t.Fatal(err)
	}
	if left := replacement.list(); len(left) != 11 {
		t.Errorf("%d are left after restoring, or the empty records were kept", len(left))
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
