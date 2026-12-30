package backup

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestArrivalRetryAfterTheHouseholdLeaves(t *testing.T) {
	f := setUp(t)
	f.edit()
	f.commitArrival()
	f.records.household = nil
	f.reopen()
	if err := f.retryArrival(t.Context()); err != nil {
		t.Fatal(err)
	}
	if f.countIn(f.standardFolder()) != 1 || len(f.arrivals) != 0 || f.settings.Latest != nil {
		t.Fatal("the previous household's backup should be published without changing the current settings")
	}
}

func TestRetryReadsTheConfirmedStageAgain(t *testing.T) {
	ctx := t.Context()
	f := setUp(t)
	f.edit()
	id := uuid.NewString()
	snapshot := filepath.Join(f.dataDir, "arrival.db")
	stage := snapshot + ".backup"
	if err := f.records.Snapshot(ctx, snapshot); err != nil {
		t.Fatal(err)
	}
	if err := f.StageArrival(ctx, household.ID, snapshot, stage); err != nil {
		t.Fatal(err)
	}
	metadata := filepath.Join(stage, "backup.json")
	if err := os.Rename(metadata, metadata+".away"); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if !f.RetainArrival(household.ID, id, stage, true) || f.status().Problem == nil {
		t.Fatal("missing metadata did not leave the stage pending")
	}
	if err := f.retryArrival(ctx); err == nil {
		t.Fatal("retry succeeded without metadata")
	}
	f.edit()
	if err := os.Rename(metadata+".away", metadata); err != nil {
		t.Fatal(err)
	}
	if err := f.retryArrival(ctx); err != nil {
		t.Fatal(err)
	}
	if files := f.list(); len(files) != 1 || f.inspect(files[0].Path, "").Accounts != 1 || f.status().Problem != nil {
		t.Fatalf("expected just the transferred records, got %v, %v", files, f.status().Problem)
	}
}

func TestMoveFallbackFollowsTheScheduledFolder(t *testing.T) {
	f := setUp(t)
	f.edit()
	ctx := t.Context()
	missing := filepath.Join(f.dataDir, "missing.db")
	id := uuid.NewString()
	if err := f.CommitArrival(ctx, household.ID, id, missing, missing+".backup"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(missing+".backup", 0o700); err != nil {
		t.Fatal(err)
	}
	if f.RetainArrival(household.ID, id, missing+".backup", true) {
		t.Fatal("retained an incomplete stage after scheduling the fallback")
	}
	drive := t.TempDir()
	f.setFolder(drive)
	if !f.isDue(ctx) || f.status().Problem == nil {
		t.Fatal("choosing a drive cancelled the first backup")
	}
	f.reopen()
	if !f.isDue(ctx) || f.status().Problem == nil {
		t.Fatal("restarting cancelled the first backup")
	}
	if err := f.backUpIfDue(ctx); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if f.countIn(drive) != 1 || f.isDue(ctx) || f.status().Problem != nil {
		t.Fatalf("the first backup is still due: %+v", f.status())
	}
}

func TestScheduledBackupsAreListedWhenLocalBackupsAreBlocked(t *testing.T) {
	f := setUp(t)
	f.setFolder(t.TempDir())
	f.edit()
	file := f.backUpAndList()[0]
	local := f.standardFolder()
	if err := os.Remove(local); err != nil {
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
