package backup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"github.com/google/uuid"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// While the move can be cancelled, the encrypted backup waits beside the incoming database.
// Once committed, the directory itself is the retry marker, independent of backup-settings.json.
func (b *Backups) pendingFolder() string { return filepath.Join(b.dir, "pending-backups") }

type arrival struct {
	dir     string
	made    *latest
	problem error
}

// StageArrival encrypts and verifies a finished incoming database before the old computer is released.
// The caller owns the staging directory and removes it on cancellation. Retrying the same snapshot
// reuses a completed stage and rebuilds one interrupted before the metadata was written.
func (b *Backups) StageArrival(ctx context.Context, householdID, snapshot, stage string) error {
	_, err := b.stageArrival(ctx, householdID, snapshot, stage)
	return err
}

func (b *Backups) stageArrival(ctx context.Context, householdID, snapshot, stage string) (*arrival, error) {
	if a, err := readArrival(stage); err == nil {
		if a.made.HouseholdID != householdID {
			return nil, store.ErrOtherHousehold
		}
		if _, err := os.Stat(filepath.Join(stage, a.made.File)); err == nil {
			// A previous Write may have installed the metadata but failed to sync its directory.
			return a, fileswap.SyncLocal(ctx, filepath.Join(stage, "backup.json"))
		} else if !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
	} else if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	if err := fileswap.RemoveAll(ctx, stage); err != nil {
		return nil, err
	}
	records, err := store.DescribeSnapshot(ctx, snapshot)
	if err != nil || records.IsUntouched {
		return nil, err
	}
	if err := os.Mkdir(stage, 0o700); err != nil {
		return nil, folderError(err)
	}
	at := b.now().UTC().Truncate(time.Microsecond)
	made, err := b.saveSnapshot(ctx, householdID, records.Version, snapshot, stage, "", at)
	if err != nil {
		return nil, err
	}
	data, err := json.Marshal(made)
	if err != nil {
		return nil, err
	}
	err = fileswap.Write(ctx, filepath.Join(stage, "backup.json"), data)
	if err != nil && !errors.Is(err, fileswap.ErrNotDurable) {
		return nil, err
	}
	return &arrival{dir: stage, made: made, problem: ErrBusy}, err
}

func readArrival(dir string) (*arrival, error) {
	data, err := os.ReadFile(filepath.Join(dir, "backup.json"))
	if err != nil {
		return nil, err
	}
	var made latest
	if err := json.Unmarshal(data, &made); err != nil {
		return nil, err
	}
	if at, ok := madeAt(made.File, made.HouseholdID); !ok || !at.Equal(made.At) || filepath.Base(made.File) != made.File {
		return nil, fmt.Errorf("invalid backup name in %s", dir)
	}
	return &arrival{dir: dir, made: &made, problem: ErrBusy}, nil
}

func (b *Backups) loadArrivals() error {
	if err := os.MkdirAll(b.pendingFolder(), 0o700); err != nil {
		return err
	}
	entries, err := os.ReadDir(b.pendingFolder())
	if err != nil {
		return err
	}
	var failed error
	for _, entry := range entries {
		id := entry.Name()
		if !entry.IsDir() || uuid.Validate(id) != nil || b.arrivals[id] != nil {
			continue
		}
		a, err := readArrival(filepath.Join(b.pendingFolder(), id))
		if err != nil {
			failed = errors.Join(failed, err)
			continue
		}
		b.arrivals[id] = a
	}
	return failed
}

// CommitArrival keeps the staged backup across restarts. Call only after the cloud confirms the move,
// before installing the database. If the backup cannot be kept, Run backs up the installed records
// as soon as possible. An inconsistent move identity still prevents installation.
func (b *Backups) CommitArrival(ctx context.Context, householdID, moveID, snapshot, stage string) error {
	if err := uuid.Validate(moveID); err != nil {
		return err
	}
	err := b.keepArrival(ctx, householdID, moveID, snapshot, stage)
	if err == nil || errors.Is(err, store.ErrOtherHousehold) {
		return err
	}
	// In particular, a server upgraded after reporting ready may have only the database.
	// The old computer has already been released, so a backup error must not prevent opening it.
	slog.Error("keeping the incoming backup", "error", err)
	b.setResult(ctx, failure{householdID, folderError(err)})
	b.checkSoon()
	return nil
}

func (b *Backups) keepArrival(ctx context.Context, householdID, moveID, snapshot, stage string) error {
	b.mu.Lock()
	existing := b.arrivals[moveID]
	b.mu.Unlock()
	if existing != nil {
		if existing.made.HouseholdID != householdID {
			return store.ErrOtherHousehold
		}
		if err := fileswap.SyncLocal(ctx, filepath.Join(existing.dir, "backup.json")); err != nil {
			slog.Warn("syncing the pending backup", "error", err)
		}
		return nil
	}
	a, err := b.stageArrival(ctx, householdID, snapshot, stage)
	if a == nil {
		return err
	}
	// The cloud already switched computers. Keep a complete copy even when its sync failed.
	if err != nil {
		slog.Warn("syncing the incoming backup", "error", err)
	}
	pending := filepath.Join(b.pendingFolder(), moveID)
	err = fileswap.RenameLocal(ctx, stage, pending)
	if err == nil || errors.Is(err, fileswap.ErrNotDurable) {
		a.dir = pending
		if err != nil {
			slog.Warn("pending backup may not survive a power cut", "error", err)
		}
	} else {
		// A complete copy can still be published from its original directory. Mark it
		// so cancellation cleanup also knows to keep it after a restart.
		a.problem = folderError(err)
		if err := fileswap.Write(ctx, filepath.Join(stage, "confirmed"), []byte(moveID)); err != nil {
			slog.Warn("marking the staged backup as confirmed", "error", err)
		}
	}
	b.mu.Lock()
	b.arrivals[moveID] = a
	b.mu.Unlock()
	return nil
}

// RetainArrival checks a staging directory before cancellation cleanup. A confirmed backup
// that could not be moved into the pending folder must be retried in place. The assignment
// can still prove confirmation if the disk was too full to write the marker.
func (b *Backups) RetainArrival(householdID, moveID, stage string, confirmed bool) bool {
	b.mu.Lock()
	defer b.mu.Unlock()
	if a := b.arrivals[moveID]; a != nil {
		return a.dir == stage
	}
	if !confirmed {
		id, err := os.ReadFile(filepath.Join(stage, "confirmed"))
		if errors.Is(err, fs.ErrNotExist) {
			return false
		}
		if err != nil || string(id) != moveID {
			slog.Warn("cannot confirm the staged backup", "path", stage, "error", err)
			return true
		}
	}
	a, err := readArrival(stage)
	if err != nil || a.made.HouseholdID != householdID {
		slog.Warn("cannot load the confirmed backup", "path", stage, "error", err)
		return true
	}
	b.arrivals[moveID] = a
	b.checkSoon()
	return true
}

// PublishArrival makes the backup available once the database is installed. The caller holds the
// household lock, so waiting for a backup that needs that lock would deadlock.
func (b *Backups) PublishArrival(ctx context.Context, moveID string) {
	b.mu.Lock()
	a := b.arrivals[moveID]
	b.mu.Unlock()
	if a == nil {
		return
	}
	if !b.Hold() {
		b.checkSoon()
		return
	}
	defer b.Release()
	if err := b.publish(ctx, moveID, a); err != nil {
		slog.Error("publishing the incoming backup", "error", err)
		b.checkSoon()
	}
}

func (b *Backups) retryArrival(ctx context.Context) error {
	b.mu.Lock()
	var err error
	if b.reloadArrivals {
		err = b.loadArrivals()
		b.reloadArrivals = err != nil
	}
	if len(b.arrivals) == 0 {
		b.mu.Unlock()
		return err
	}
	b.mu.Unlock()
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	household, paired := b.records.Household()
	if !paired {
		return err
	}
	b.mu.Lock()
	pending := make(map[string]*arrival)
	for id, a := range b.arrivals {
		if a.made.HouseholdID == household.ID {
			pending[id] = a
		}
	}
	b.mu.Unlock()
	for id, a := range pending {
		err = errors.Join(err, b.publish(ctx, id, a))
	}
	return err
}

func (b *Backups) publish(ctx context.Context, moveID string, a *arrival) (err error) {
	defer func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if err == nil {
			delete(b.arrivals, moveID)
		} else {
			a.problem = err
		}
	}()
	made, folder := a.made, b.standardFolder()
	if err := os.MkdirAll(folder, 0o700); err != nil {
		return folderError(err)
	}
	source := Backup{Path: filepath.Join(a.dir, made.File), MadeAt: made.At}
	if err := copyTo(ctx, source, folder); err != nil {
		return folderError(err)
	}
	if err := verify(ctx, filepath.Join(folder, made.File), b.keys.current(), made.Sum); err != nil {
		return folderError(err)
	}
	b.mu.Lock()
	last := *b.settings.latestFor("")
	b.mu.Unlock()
	if last == nil || last.HouseholdID != made.HouseholdID || !last.At.After(made.At) {
		if err := b.remember(ctx, "", made); err != nil {
			return folderError(err)
		}
	}
	// A crash halfway through cleanup must not turn a published backup into a broken retry.
	done := filepath.Join(b.workFolder(), filepath.Base(a.dir))
	if err := fileswap.Rename(ctx, a.dir, done); err != nil {
		return err
	}
	if err := fileswap.RemoveAll(ctx, done); err != nil {
		slog.Warn("removing a published backup's staging folder", "error", err)
	}
	return nil
}
