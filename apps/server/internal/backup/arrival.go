package backup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"maps"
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
	b.mu.Lock()
	committed, err := b.findArrival(b.incomingMove)
	b.mu.Unlock()
	if err != nil {
		return err
	}
	if committed != nil {
		if committed.made.HouseholdID != householdID {
			return store.ErrOtherHousehold
		}
		// The saved assignment can predate the move into the pending folder.
		return fileswap.SyncLocal(ctx, filepath.Join(committed.dir, "backup.json"))
	}
	_, err = b.stageArrival(ctx, householdID, snapshot, stage)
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
		return nil, &Error{Damaged, err}
	}
	if at, ok := madeAt(made.File, made.HouseholdID); !ok || !at.Equal(made.At) || filepath.Base(made.File) != made.File {
		return nil, &Error{Damaged, fmt.Errorf("invalid backup name in %s", dir)}
	}
	return &arrival{dir: dir, made: &made, problem: ErrBusy}, nil
}

func (b *Backups) loadArrivals() error {
	var failed error
	if b.fallback.MoveID == "" {
		failed = b.loadFallback()
	}
	if err := os.MkdirAll(b.pendingFolder(), 0o700); err != nil {
		return errors.Join(failed, err)
	}
	entries, err := os.ReadDir(b.pendingFolder())
	if err != nil {
		return errors.Join(failed, err)
	}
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

// SetIncomingMove holds back the named backup until installation finishes. After a crash
// the saved assignment can still be moving in while the committed copy is already pending.
// Pass an empty ID when there is no incoming move.
func (b *Backups) SetIncomingMove(moveID string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.incomingMove != moveID {
		b.incomingMove = moveID
		b.checkSoon()
	}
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
	b.mu.Lock()
	b.fallbackErr = folderError(err)
	b.fallback = moveFallback{MoveID: moveID, HouseholdID: householdID}
	if err := b.saveFallback(ctx, b.fallback); err != nil {
		slog.Error("saving the need for a backup after the move", "error", err)
	}
	b.mu.Unlock()
	b.checkSoon()
	return nil
}

// A failed settings write must not cancel a move backup. Keep the move ID after success
// so a temporarily inaccessible, unfinished stage can still be recognized on restart.
type moveFallback struct {
	MoveID      string `json:"moveId"`
	HouseholdID string `json:"householdId"`
	Done        bool   `json:"done"`
}

func (f moveFallback) dueFor(id string) bool {
	return f.HouseholdID != "" && f.HouseholdID == id && !f.Done
}

func (b *Backups) fallbackPath() string {
	return filepath.Join(b.dir, "backup-after-move.json")
}

func (b *Backups) loadFallback() error {
	data, err := os.ReadFile(b.fallbackPath())
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	var f moveFallback
	if err := json.Unmarshal(data, &f); err != nil {
		return err
	}
	if uuid.Validate(f.MoveID) != nil || f.HouseholdID == "" {
		return errors.New("invalid move backup marker")
	}
	b.fallback = f
	return nil
}

func (b *Backups) saveFallback(ctx context.Context, f moveFallback) error {
	data, err := json.Marshal(f)
	if err != nil {
		return err
	}
	return fileswap.Write(ctx, b.fallbackPath(), data)
}

func (b *Backups) finishFallback(ctx context.Context, householdID string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if !b.fallback.dueFor(householdID) {
		return
	}
	done := b.fallback
	done.Done = true
	if err := b.saveFallback(ctx, done); err != nil {
		b.fallbackErr = folderError(err)
		slog.Warn("recording the first backup after the move", "error", err)
		return
	}
	b.fallback, b.fallbackErr = done, nil
}

// A folder may allow opening a known move by name even when listing it failed.
// The caller holds mu.
func (b *Backups) findArrival(moveID string) (*arrival, error) {
	if a := b.arrivals[moveID]; a != nil || b.discoveryErr == nil || moveID == "" {
		return a, nil
	}
	dir := filepath.Join(b.pendingFolder(), moveID)
	if _, err := os.Stat(dir); errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	} else if err != nil {
		return nil, err
	}
	a, err := readArrival(dir)
	if err == nil {
		b.arrivals[moveID] = a
	}
	return a, err
}

func (b *Backups) keepArrival(ctx context.Context, householdID, moveID, snapshot, stage string) error {
	b.mu.Lock()
	existing, err := b.findArrival(moveID)
	b.mu.Unlock()
	if err != nil {
		return err
	}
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

type unreadStage struct {
	householdID string
	dir         string
	confirmed   bool
	fallback    bool
	problem     error
}

func (b *Backups) loadStage(moveID string, s *unreadStage) (*arrival, error) {
	if b.fallback.MoveID == moveID && b.fallback.HouseholdID == s.householdID {
		s.fallback = true
	}
	if !s.confirmed && !s.fallback {
		id, err := os.ReadFile(filepath.Join(s.dir, "confirmed"))
		if errors.Is(err, fs.ErrNotExist) {
			// A failed scan may have hidden the only proof of confirmation.
			if b.fallback.MoveID == "" && b.discoveryErr != nil {
				if err := b.loadFallback(); err != nil {
					return nil, err
				}
				s.fallback = b.fallback.MoveID == moveID && b.fallback.HouseholdID == s.householdID
			}
			if !s.fallback {
				return nil, nil
			}
		} else if err != nil {
			return nil, err
		} else if string(id) != moveID {
			return nil, fmt.Errorf("wrong move ID in %s", s.dir)
		}
	}
	a, err := readArrival(s.dir)
	if s.fallback && errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	if a.made.HouseholdID != s.householdID {
		return nil, store.ErrOtherHousehold
	}
	return a, nil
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
	s := unreadStage{householdID: householdID, dir: stage, confirmed: confirmed}
	a, err := b.loadStage(moveID, &s)
	switch {
	case err != nil:
		slog.Warn("loading a staged backup", "path", stage, "error", err)
		// A matching fallback already reports the failure and clears it after a
		// successful live backup. Keep the damaged copy for possible recovery.
		if s.fallback && ProblemOf(err) == Damaged {
			delete(b.unreadStages, moveID)
			return true
		}
		if b.unreadStages == nil {
			b.unreadStages = make(map[string]unreadStage)
		}
		s.problem = folderError(err)
		b.unreadStages[moveID] = s
	case a == nil:
		delete(b.unreadStages, moveID)
		return false
	default:
		delete(b.unreadStages, moveID)
		b.arrivals[moveID] = a
	}
	b.checkSoon()
	return true
}

// PublishArrival makes the backup available once the database is installed. The caller holds the
// household lock, so waiting for a backup that needs that lock would deadlock.
func (b *Backups) PublishArrival(ctx context.Context, moveID string) {
	if !b.Hold() {
		b.checkSoon()
		return
	}
	defer b.Release()
	b.mu.Lock()
	a := b.arrivals[moveID]
	b.mu.Unlock()
	if a == nil {
		return
	}
	if err := b.publish(ctx, moveID, a, true); err != nil {
		slog.Error("publishing the incoming backup", "error", err)
		b.checkSoon()
	}
}

func (b *Backups) retryArrival(ctx context.Context) error {
	b.mu.Lock()
	if b.discoveryErr != nil {
		b.discoveryErr = folderError(b.loadArrivals())
	}
	err := b.discoveryErr
	for id, stage := range b.unreadStages {
		if id == b.incomingMove {
			continue
		}
		a, stageErr := b.loadStage(id, &stage)
		if stage.fallback && ProblemOf(stageErr) == Damaged {
			delete(b.unreadStages, id)
			continue
		}
		if stageErr == nil && a == nil {
			stageErr = os.RemoveAll(stage.dir)
		}
		if stageErr != nil {
			stage.problem = folderError(stageErr)
			b.unreadStages[id] = stage
			err = errors.Join(err, stage.problem)
			continue
		}
		delete(b.unreadStages, id)
		if a != nil && b.arrivals[id] == nil {
			b.arrivals[id] = a
		}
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
	b.mu.Lock()
	pending := maps.Clone(b.arrivals)
	delete(pending, b.incomingMove)
	b.mu.Unlock()
	household, paired := b.records.Household()
	for id, a := range pending {
		// Backups remain on this computer after a household leaves. Publishing one
		// must not change the current household's record of its latest backup.
		active := paired && household.ID == a.made.HouseholdID
		err = errors.Join(err, b.publish(ctx, id, a, active))
	}
	return err
}

func (b *Backups) publish(ctx context.Context, moveID string, a *arrival, active bool) (err error) {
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
	if active && (last == nil || last.HouseholdID != made.HouseholdID || !last.At.After(made.At)) {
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
