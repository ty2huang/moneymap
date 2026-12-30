package backup

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
)

func TestArrivalWaitsForInstallationAfterRestart(t *testing.T) {
	f := setUp(t)
	f.edit()
	id := f.commitArrival()
	f.records.household = nil
	f.reopen()
	f.SetIncomingMove(id)
	if err := f.retryArrival(t.Context()); err != nil {
		t.Fatal(err)
	}
	if f.countIn(f.standardFolder()) != 0 || len(f.arrivals) != 1 {
		t.Fatal("published before installation")
	}
	f.records.household = &household
	if err := f.CommitArrival(t.Context(), household.ID, id, "", ""); err != nil {
		t.Fatal(err)
	}
	f.PublishArrival(t.Context(), id)
	f.SetIncomingMove("")
	if err := f.retryArrival(t.Context()); err != nil {
		t.Fatal(err)
	}
	if f.countIn(f.standardFolder()) != 1 || len(f.arrivals) != 0 || f.status().Problem != nil {
		t.Fatal("replaying the confirmation did not publish exactly one backup")
	}
}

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

func TestDamagedStageIsReportedUntilRepaired(t *testing.T) {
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
	saved, err := os.ReadFile(metadata)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(metadata, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if !f.RetainArrival(household.ID, id, stage, true) {
		t.Fatal("discarded a confirmed backup with damaged metadata")
	}
	wantProblem(t, f.status().Problem, Damaged)
	wantProblem(t, f.retryArrival(ctx), Damaged)
	if err := os.WriteFile(metadata, saved, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := f.retryArrival(ctx); err != nil {
		t.Fatal(err)
	}
	if files := f.list(); len(files) != 1 || f.inspect(files[0].Path, "").Accounts != 1 || f.status().Problem != nil {
		t.Fatalf("after repairing the metadata: %v, %v", files, f.status().Problem)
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
	f.blockSettings()
	id := uuid.NewString()
	if err := f.CommitArrival(ctx, household.ID, id, missing, missing+".backup"); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(f.settingsPath()); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if !f.isDue(ctx) || f.status().Problem == nil {
		t.Fatal("lost the fallback after a failed settings write and restart")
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
	marker := f.fallbackPath()
	if err := os.Rename(marker, marker+".saved"); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(marker, []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if f.status().Problem == nil {
		t.Fatal("unreadable marker not reported")
	}
	if err := os.Rename(marker+".saved", marker); err != nil {
		t.Fatal(err)
	}
	if err := f.retryArrival(ctx); err != nil || f.status().Problem != nil || f.isDue(ctx) {
		t.Fatalf("failed to reload a completed marker: %v, %+v", err, f.status())
	}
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
