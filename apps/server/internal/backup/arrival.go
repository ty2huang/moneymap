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
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// The encrypted copy of the records that a move brings waits in the data folder, under one of these and the name that it
// gets in the standard backup folder. It's arrived once the move is confirmed. That's in the name so that nothing else has to
// be saved to keep it.
const (
	arriving = "arriving-"
	arrived  = "arrived-"
)

var arrivalFile = regexp.MustCompile(`^(?:arriving|arrived)-(moneymap-(.{36})-([^-]+)-(.{36})\.db\.gz\.age)$`)

type arrival struct {
	path                string
	file                string // its name as a backup
	householdID, moveID string
	at                  time.Time
}

// arrivalName has the move's id, so that trying again doesn't make another backup.
func arrivalName(householdID, moveID string, at time.Time) string {
	return prefix(householdID) + at.UTC().Format(timeInName) + "-" + moveID + extension
}

// arrivals returns the finished copies under arriving or arrived.
func (b *Backups) arrivals(state string) ([]arrival, error) {
	entries, err := os.ReadDir(b.dir)
	if err != nil {
		return nil, folderError(err)
	}
	var found []arrival
	for _, entry := range entries {
		parts := arrivalFile.FindStringSubmatch(entry.Name())
		if parts == nil || !strings.HasPrefix(entry.Name(), state) {
			continue
		}
		at, err := time.Parse(timeInName, parts[3])
		if err != nil {
			continue
		}
		found = append(found, arrival{
			path: filepath.Join(b.dir, entry.Name()), file: parts[1], householdID: parts[2], moveID: parts[4], at: at,
		})
	}
	return found, nil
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
func (b *Backups) StageArrival(ctx context.Context, householdID, moveID, snapshot string) error {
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
		if err := b.sealArrival(ctx, householdID, moveID, snapshot); err != nil {
			return folderError(err)
		}
	}
	b.mu.Lock()
	b.staged = moveID
	b.mu.Unlock()
	return nil
}

func (b *Backups) sealArrival(ctx context.Context, householdID, moveID, snapshot string) error {
	before, err := b.arrivals(arriving)
	if err != nil {
		return err
	}
	for _, one := range before {
		if one.moveID != moveID {
			continue
		}
		// Confirming the move cancels this, and then needs the copy.
		if err := open(ctx, one.path, io.Discard, b.keys.current()); err == nil || ctx.Err() != nil {
			return err
		}
	}
	b.dropStaged(ctx, "")
	path := filepath.Join(b.dir, arriving+arrivalName(householdID, moveID, b.now()))
	_, err = seal(ctx, snapshot, path, b.keys.current())
	return err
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
	if _, err := b.confirmed(ctx); err != nil {
		slog.Warn("confirming the copy of the records that arrived", "error", err)
	}
	b.checkSoon()
}

// confirmed returns the copies that wait to become backups. That includes the latest move's, which it renames first. The
// caller holds mu.
func (b *Backups) confirmed(ctx context.Context) ([]arrival, error) {
	staged, err := b.arrivals(arriving)
	if err != nil {
		return nil, err
	}
	for _, one := range staged {
		if one.moveID != b.settings.Move.ID {
			continue
		}
		if err := fileswap.RenameDurably(ctx, one.path, filepath.Join(b.dir, arrived+one.file)); err != nil {
			return nil, folderError(err)
		}
	}
	return b.arrivals(arrived)
}

// DropArrivals deletes the copies for moves that were cancelled. movingIn is the id of the move that isn't confirmed yet,
// or empty.
func (b *Backups) DropArrivals(ctx context.Context, movingIn string) {
	b.mu.Lock()
	if b.staged != movingIn {
		b.staged = ""
	}
	b.mu.Unlock()
	b.dropStaged(ctx, movingIn)
}

// dropStaged also deletes unfinished ones. It keeps the latest move's, which can still have this name if renaming it failed.
func (b *Backups) dropStaged(ctx context.Context, movingIn string) {
	b.mu.Lock()
	confirmed := b.settings.Move.ID
	b.mu.Unlock()
	entries, err := os.ReadDir(b.dir)
	if err != nil {
		slog.Warn("looking for copies from earlier moves", "error", err)
	}
	for _, entry := range entries {
		file, isStaged := strings.CutPrefix(entry.Name(), arriving)
		if !isStaged || slices.ContainsFunc([]string{movingIn, confirmed}, func(moveID string) bool {
			return moveID != "" && strings.Contains(file, moveID)
		}) {
			continue
		}
		if err := fileswap.Remove(ctx, filepath.Join(b.dir, entry.Name())); err != nil {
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

// keepArrivals puts the copies of records that arrived in the standard folder. It also does that after the household left.
// If the latest move has no usable copy, isArrivalDue is true from then on.
func (b *Backups) keepArrivals(ctx context.Context) error {
	b.mu.Lock()
	moved, isLost := b.settings.Move, b.isCopyLost
	copies, err := b.confirmed(ctx)
	if err != nil {
		b.arrivalErr = err
	}
	b.mu.Unlock()
	if err != nil {
		return err
	}
	isDue := moved.ID != "" && !moved.IsBackedUp && !isLost
	if len(copies) == 0 && !isDue {
		return nil
	}
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	var latestErr error
	isLost = isLost || isDue
	for _, one := range copies {
		isUsable, problem := b.keepArrival(ctx, one)
		err = errors.Join(err, problem)
		if isUsable && one.moveID == moved.ID {
			isLost, latestErr = false, problem
		}
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.settings.Move.ID == moved.ID {
		b.isCopyLost, b.arrivalErr = isLost, latestErr
	}
	return err
}

// keepArrival deletes the copy if it can never be a backup.
func (b *Backups) keepArrival(ctx context.Context, one arrival) (isUsable bool, err error) {
	made, err := b.readArrival(ctx, one)
	switch ProblemOf(err) {
	case Damaged, WrongKey:
		slog.Error("the copy of the records that arrived doesn't open", "error", err)
		return false, fileswap.RemoveAll(ctx, one.path)
	}
	if err != nil {
		return true, err
	}
	return true, b.publishArrival(ctx, one, made)
}

func (b *Backups) publishArrival(ctx context.Context, from arrival, made *latest) error {
	if err := os.MkdirAll(b.standardFolder(), 0o700); err != nil {
		return folderError(err)
	}
	source, err := openBackup(from.path)
	if err != nil {
		return openError(err)
	}
	to := filepath.Join(b.standardFolder(), from.file)
	if err := errors.Join(copyBackup(ctx, source, to, made.At), source.Close()); err != nil {
		return folderError(err)
	}
	household, paired := b.records.Household()
	err = b.change(ctx, func(s *settings) {
		// After the household left, this is about another one's backups.
		if newest := s.latestFor(""); paired && household.ID == from.householdID &&
			(*newest == nil || (*newest).HouseholdID != from.householdID || made.At.After((*newest).At)) {
			*newest = made
		}
		if s.Move.ID == from.moveID {
			s.Move.IsBackedUp = true
		}
	})
	if err != nil {
		return folderError(err)
	}
	slog.Info("backed up the records that arrived")
	return fileswap.Remove(context.WithoutCancel(ctx), from.path)
}

// readArrival verifies the copy again, because the computer may have restarted since StageArrival.
func (b *Backups) readArrival(ctx context.Context, from arrival) (*latest, error) {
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
	err = open(ctx, from.path, io.MultiWriter(file, sum), b.keys.current())
	if err := errors.Join(err, file.Close()); err != nil {
		return nil, folderError(err)
	}
	records, err := store.DescribeSnapshot(ctx, work)
	if err != nil {
		// The next scheduled backup is then a new file, even if nothing changed.
		slog.Warn("finding out the version of the records that arrived", "error", err)
	}
	return &latest{
		HouseholdID: from.householdID, At: from.at, File: from.file, Records: records.Version, Sum: sum.Sum(nil),
	}, nil
}
