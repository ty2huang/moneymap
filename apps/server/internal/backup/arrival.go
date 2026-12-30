package backup

import (
	"context"
	"errors"
	"log/slog"
	"os"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// BackUpArrival saves the finished snapshot of an incoming household in the standard folder before it goes live.
// The cloud has already switched servers. On failure, let the household open and retry locally.
func (b *Backups) BackUpArrival(ctx context.Context, householdID, path string) {
	err := b.backUpArrival(ctx, householdID, path)
	b.arrivalResult(ctx, householdID, err, false)
	if err != nil {
		slog.Error("backing up the incoming records", "error", err)
		b.checkSoon()
	}
}

func (b *Backups) backUpArrival(ctx context.Context, householdID, path string) error {
	// The caller holds the household lock. Neither wait for a backup nor ask Records for the snapshot.
	if !b.Hold() {
		return ErrBusy
	}
	defer b.Release()
	records, err := store.DescribeSnapshot(ctx, path)
	if err != nil || records.IsUntouched {
		return err
	}
	b.mu.Lock()
	last := *b.settings.latestFor("")
	b.mu.Unlock()
	// The previous attempt may have saved the backup but failed to put the database in place.
	if last != nil && last.HouseholdID == householdID && last.Records == records.Version &&
		b.isNewestAndWhole(ctx, b.standardFolder(), last) {
		return nil
	}
	if err := os.MkdirAll(b.standardFolder(), 0o700); err != nil {
		return err
	}
	at := b.now().UTC().Truncate(time.Microsecond)
	made, err := b.saveSnapshot(ctx, householdID, records.Version, path, b.standardFolder(), "", at)
	if err != nil {
		return err
	}
	return b.remember(ctx, "", made)
}

func (b *Backups) retryArrival(ctx context.Context) error {
	b.mu.Lock()
	pending := b.settings.PendingArrival
	b.mu.Unlock()
	if pending == "" {
		return nil
	}
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	household, paired := b.records.Household()
	if !paired || household.ID != pending {
		return nil
	}
	_, err := b.backUpUnlessSame(ctx, household, "", "")
	if errors.Is(err, errNothingSaved) {
		err = nil
	}
	b.arrivalResult(ctx, household.ID, err, true)
	return err
}

func (b *Backups) arrivalResult(ctx context.Context, householdID string, problem error, retry bool) {
	b.mu.Lock()
	defer b.mu.Unlock()
	// A retry can finish after another household has arrived.
	if (retry || problem == nil) && b.settings.PendingArrival != householdID {
		return
	}
	pending := householdID
	if problem == nil {
		pending = ""
	}
	b.arrivalProblem = problem
	if b.settings.PendingArrival == pending && !b.arrivalUnsaved {
		return
	}
	if err := b.changeLocked(ctx, func(s *settings) { s.PendingArrival = pending }); err != nil {
		// Even with a full disk, keep trying while this server is running.
		b.settings.PendingArrival = pending
		b.arrivalUnsaved = true
		slog.Error("saving whether to retry the incoming backup", "error", err)
	}
}
