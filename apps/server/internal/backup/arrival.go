package backup

import (
	"cmp"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// arrived is followed by a move's id. An encrypted copy of the records that the move brings waits under this name in the
// data folder until it can go to the standard backup folder.
const arrived = "arrived-"

func (b *Backups) arrivalPath(moveID string) string {
	return filepath.Join(b.dir, arrived+moveID+extension)
}

// move is the latest one that brought a household here.
type move struct {
	ID          string `json:"id"`
	HouseholdID string `json:"householdId"`
	// IsBackedUp is whether this computer has made a backup of the records that arrived, or of later ones if the copy of
	// those was lost.
	IsBackedUp bool `json:"isBackedUp"`
}

// StageArrival makes and verifies the encrypted copy while the old computer still has the records. snapshot is the
// finished database. It keeps a copy that's there already if it opens, also after a restart.
func (b *Backups) StageArrival(ctx context.Context, moveID, snapshot string) error {
	b.mu.Lock()
	isStaged := b.staged == moveID
	b.mu.Unlock()
	if isStaged {
		return nil
	}
	records, err := store.DescribeSnapshot(ctx, snapshot)
	if err != nil {
		slog.Warn("finding out if the records that arrive need a backup", "error", err)
	}
	if err != nil || !records.IsUntouched {
		if err := b.sealArrival(ctx, snapshot, b.arrivalPath(moveID)); err != nil {
			return folderError(err)
		}
	}
	b.mu.Lock()
	b.staged = moveID
	b.mu.Unlock()
	return nil
}

func (b *Backups) sealArrival(ctx context.Context, snapshot, path string) error {
	// Only a verified copy gets this name, and the move can be confirmed while this makes another one.
	if err := open(ctx, path, io.Discard, b.keys.current()); err == nil {
		return nil
	}
	for _, left := range []string{path, path + partialExtension} {
		if err := fileswap.RemoveAll(ctx, left); err != nil {
			return err
		}
	}
	if _, err := seal(ctx, snapshot, path, b.keys.current()); err != nil {
		return err
	}
	// This becomes the backup's date.
	return os.Chtimes(path, time.Time{}, b.now())
}

// Arrived makes a backup due for a household that a confirmed move brought here, unless that move had one. Run puts the
// copy from StageArrival in the standard folder, or backs up the current records if there's no such copy. Call it each
// time the server starts to serve the household, because saving the move here can fail.
func (b *Backups) Arrived(ctx context.Context, householdID, moveID string, records interface {
	Describe(context.Context) (store.Description, error)
}) {
	b.mu.Lock()
	isKnown := b.settings.Move.ID == moveID
	b.mu.Unlock()
	if isKnown {
		return
	}
	// Not while holding mu, which StatusFor waits for with the records locked.
	described, err := records.Describe(ctx)
	if err != nil {
		slog.Warn("finding out if a move needs a backup", "error", err)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	b.isCopyLost, b.arrivalErr = false, nil
	set := func(s *settings) {
		s.Move = move{ID: moveID, HouseholdID: householdID, IsBackedUp: err == nil && described.IsUntouched}
	}
	if err := b.changeLocked(ctx, set); err != nil {
		slog.Warn("saving which move brought the household", "error", err)
		set(&b.settings)
	}
	b.checkSoon()
}

// DropArrivals deletes the copies for moves that were cancelled or that have a backup now. movingIn is the id of the move
// that isn't confirmed yet, or empty.
func (b *Backups) DropArrivals(ctx context.Context, movingIn string) {
	b.mu.Lock()
	if b.staged != movingIn {
		b.staged = ""
	}
	moved := b.settings.Move
	b.mu.Unlock()
	files, err := filepath.Glob(filepath.Join(b.dir, arrived+"*"+extension+"*"))
	if err != nil {
		slog.Warn("looking for copies from earlier moves", "error", err)
	}
	for _, file := range files {
		isNeeded := movingIn != "" && strings.HasPrefix(file, b.arrivalPath(movingIn)) ||
			!moved.IsBackedUp && file == b.arrivalPath(moved.ID)
		if isNeeded {
			continue
		}
		if err := fileswap.Remove(ctx, file); err != nil {
			slog.Warn("deleting the copy from an earlier move", "error", err)
		}
	}
}

// isArrivalDue is whether the current records need a backup because the copy of the ones that arrived is lost. The caller
// holds mu.
func (b *Backups) isArrivalDue(householdID string) bool {
	return b.isCopyLost && !b.settings.Move.IsBackedUp && b.settings.Move.HouseholdID == householdID
}

// arrivalProblem is nil once there's a backup from the household's move here. The caller holds mu.
func (b *Backups) arrivalProblem(householdID string) error {
	if b.settings.Move.IsBackedUp || b.settings.Move.HouseholdID != householdID {
		return nil
	}
	return cmp.Or(b.arrivalErr, ErrBusy)
}

// keepArrival puts the copy of the records that arrived in the standard folder. It also does that after the household
// left. Without a usable copy it returns nil, and isArrivalDue is true from then on.
func (b *Backups) keepArrival(ctx context.Context) error {
	b.mu.Lock()
	moved, isLost := b.settings.Move, b.isCopyLost
	b.mu.Unlock()
	if moved.ID == "" || moved.IsBackedUp || isLost {
		return nil
	}
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	err := b.publishArrival(ctx, moved)
	switch ProblemOf(err) {
	case BackupMissing, Damaged, WrongKey:
		slog.Warn("backing up the current records instead of the ones that arrived", "error", err)
		isLost, err = true, nil
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.settings.Move.ID == moved.ID {
		b.isCopyLost, b.arrivalErr = isLost, err
	}
	return err
}

func (b *Backups) publishArrival(ctx context.Context, from move) error {
	path := b.arrivalPath(from.ID)
	made, err := b.readArrival(ctx, from, path)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(b.standardFolder(), 0o700); err != nil {
		return folderError(err)
	}
	source, err := openBackup(path)
	if err != nil {
		return openError(err)
	}
	to := filepath.Join(b.standardFolder(), made.File)
	if err := errors.Join(copyBackup(ctx, source, to, made.At), source.Close()); err != nil {
		return folderError(err)
	}
	household, paired := b.records.Household()
	err = b.change(ctx, func(s *settings) {
		// After the household left, this is about another one's backups.
		if newest := s.latestFor(""); paired && household.ID == from.HouseholdID &&
			(*newest == nil || (*newest).HouseholdID != from.HouseholdID || made.At.After((*newest).At)) {
			*newest = made
		}
		if s.Move.ID == from.ID {
			s.Move.IsBackedUp = true
		}
	})
	if err != nil {
		return folderError(err)
	}
	slog.Info("backed up the records that arrived")
	if err := fileswap.Remove(context.WithoutCancel(ctx), path); err != nil {
		slog.Warn("deleting the copy of the records that arrived", "error", err)
	}
	return nil
}

// readArrival verifies the copy again, because the computer may have restarted since StageArrival.
func (b *Backups) readArrival(ctx context.Context, from move, path string) (*latest, error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, openError(err)
	}
	work, done, err := b.workspace(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	file, err := os.OpenFile(work, os.O_CREATE|os.O_WRONLY|os.O_EXCL, 0o600)
	if err != nil {
		return nil, folderError(err)
	}
	sum := sha256.New()
	err = open(ctx, path, io.MultiWriter(file, sum), b.keys.current())
	if err := errors.Join(err, file.Close()); err != nil {
		return nil, folderError(err)
	}
	records, err := store.DescribeSnapshot(ctx, work)
	if err != nil {
		// The next scheduled backup is then a new file, even if nothing changed.
		slog.Warn("finding out the version of the records that arrived", "error", err)
	}
	at := info.ModTime().UTC().Truncate(time.Microsecond)
	return &latest{
		HouseholdID: from.HouseholdID, At: at, Records: records.Version, Sum: sum.Sum(nil),
		// Always the same name for a move, so that trying again doesn't make another file.
		File: prefix(from.HouseholdID) + at.Format(timeInName) + "-" + from.ID + extension,
	}, nil
}
