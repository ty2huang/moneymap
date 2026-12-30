// Package backup keeps encrypted copies of the household's records in a folder that someone chooses, and restores them.
package backup

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"filippo.io/age"
	"golang.org/x/sync/singleflight"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
)

const (
	checkEvery = time.Minute
	firstRetry = 5 * time.Minute
	maxRetry   = time.Hour

	// Apps give up on their whole connection when an answer takes 15 seconds.
	listTimeout = 8 * time.Second
)

// Records are what gets backed up.
type Records interface {
	// Household is false while the server isn't paired.
	Household() (store.Household, bool)
	Describe(context.Context) (store.Description, error)
	// Snapshot writes a copy of the records to a new file.
	Snapshot(ctx context.Context, path string) error
	// Replace switches to the database at path, and takes the file. It calls keep first, once nothing can change the old
	// records anymore, and only goes on if that works.
	Replace(ctx context.Context, path string, keep func() error) error
}

// Backups makes backups on a schedule. Its settings are this computer's own, so restoring a backup doesn't change them.
type Backups struct {
	dir     string
	records Records
	now     func() time.Time

	// Held while a backup or restore runs, and before mu if both are.
	running chan struct{}
	wake    chan struct{}
	started chan struct{} // a task

	startWithin time.Duration
	slow        singleflight.Group // for soon

	mu           sync.Mutex
	settings     settings
	keys         *keys
	failure      failure
	arrivals     map[string]*arrival
	discoveryErr error
	unreadStages map[string]unreadStage
	fallbackErr  error
	// isFolderDurable is false while a power cut could bring back another folder. After a start that's not known.
	isFolderDurable bool
	task            *Task // the latest one, or nil
}

// failure is why the latest backup failed, if it did.
type failure struct {
	householdID string
	err         error
}

type settings struct {
	Folder       string   `json:"folder,omitempty"` // empty is the standard folder
	Schedule     Schedule `json:"schedule"`
	KeyConfirmed bool     `json:"keyConfirmed"`
	// Latest is the last backup that worked, in this folder.
	Latest *latest `json:"latest,omitempty"`
	// Since is when someone last chose the folder or the schedule, or when StartedFor first had something to back up.
	// Scheduled times before it don't count, so that none of these makes a backup by itself.
	Since time.Time `json:"since,omitzero"`
	// HadBackupsOf is the id of the household whose backups were in the folder when it was chosen, even if none of them
	// opened.
	HadBackupsOf string `json:"hadBackupsOf,omitempty"`
	// LatestHere is the newest local backup while scheduled backups go to another folder.
	LatestHere *latest `json:"latestHere,omitempty"`
	// StartedFor is a household's id.
	StartedFor string `json:"startedFor,omitempty"`
	// FailedFor is the id of the household whose latest backup failed, so that a restart doesn't stop it from being tried
	// again.
	FailedFor string `json:"failedFor,omitempty"`
	// ArrivalDueFor follows the household if the owner changes the scheduled folder
	// before the first backup of a move that had no usable staged copy.
	ArrivalDueFor string `json:"arrivalDueFor,omitempty"`
}

type latest struct {
	HouseholdID string    `json:"householdId"`
	At          time.Time `json:"at"`
	File        string    `json:"file"`
	// Sum is the SHA-256 of the database in the file.
	Sum []byte `json:"sum,omitempty"`
	// Records is the store.Description's Version, or empty if that's not known.
	Records string `json:"records,omitempty"`
	// CheckedAt is when the records last turned out to be the same as in this backup.
	CheckedAt time.Time `json:"checkedAt,omitzero"`
}

// New keeps the settings and the recovery key in the server's data folder. No other server may be using that folder,
// because this deletes unfinished work in it.
func New(ctx context.Context, dataDir string) (*Backups, error) {
	dir, err := filepath.Abs(dataDir)
	if err != nil {
		return nil, err
	}
	b := &Backups{
		dir: dir, now: time.Now, running: make(chan struct{}, 1), wake: make(chan struct{}, 1),
		started: make(chan struct{}, 1), startWithin: startWithin, settings: settings{Schedule: defaultSchedule},
	}
	// A power cut can leave some behind.
	if err := fileswap.RemoveAll(ctx, b.workFolder()); err != nil {
		return nil, err
	}
	if err := os.MkdirAll(b.workFolder(), 0o700); err != nil {
		return nil, err
	}
	b.arrivals = make(map[string]*arrival)
	if err := b.loadArrivals(); err != nil {
		slog.Warn("loading pending backups", "error", err)
		b.discoveryErr = folderError(err)
	}
	if err := os.MkdirAll(b.standardFolder(), 0o700); err != nil {
		// The saved assignment can identify more pending backups after New. Each
		// local write tries creating this folder again before using it.
		slog.Warn("creating the local backup folder", "error", err)
		for _, a := range b.arrivals {
			a.problem = folderError(err)
		}
	}
	if b.keys, err = loadKeys(ctx, b.keysPath()); err != nil {
		return nil, err
	}
	if err := b.readSettings(&b.settings); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	return b, nil
}

func (b *Backups) readSettings(into *settings) error {
	data, err := os.ReadFile(b.settingsPath())
	if err != nil {
		return err
	}
	if err := json.Unmarshal(data, into); err != nil {
		return fmt.Errorf("%s: %w", b.settingsPath(), err)
	}
	return nil
}

func (b *Backups) settingsPath() string   { return filepath.Join(b.dir, "backup-settings.json") }
func (b *Backups) keysPath() string       { return filepath.Join(b.dir, "recovery-keys.txt") }
func (b *Backups) standardFolder() string { return filepath.Join(b.dir, "backups") }

// workFolder is for unencrypted copies, which are deleted right after use.
func (b *Backups) workFolder() string { return filepath.Join(b.dir, "backup-work") }

// Use sets the records to back up. Call it once, before anything but New.
func (b *Backups) Use(records Records) { b.records = records }

// change also returns nil if a power cut could undo it.
func (b *Backups) change(ctx context.Context, do func(*settings)) error {
	err := b.changeDurably(ctx, do)
	if errors.Is(err, fileswap.ErrNotDurable) {
		slog.Warn("saving the backup settings", "error", err)
		return nil
	}
	return err
}

// changeDurably returns fileswap.ErrNotDurable if the change is made, but a power cut could undo it.
func (b *Backups) changeDurably(ctx context.Context, do func(*settings)) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.changeLocked(ctx, do)
}

// changeLocked is changeDurably for a caller that holds mu.
func (b *Backups) changeLocked(ctx context.Context, do func(*settings)) error {
	next := b.settings
	do(&next)
	data, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return err
	}
	err = fileswap.Write(ctx, b.settingsPath(), data)
	b.isFolderDurable = err == nil || b.isFolderDurable && next.Folder == b.settings.Folder
	if err == nil || errors.Is(err, fileswap.ErrNotDurable) {
		// The file has the new ones, so a restart would use them too.
		b.settings = next
	}
	return err
}

func (b *Backups) makeFolderDurable(ctx context.Context) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.isFolderDurable {
		return nil
	}
	// After some errors the file has another folder than the settings here.
	var saved settings
	if err := b.readSettings(&saved); err == nil && saved.Folder == b.settings.Folder {
		// This also works if there's no space for a new file.
		if err := fileswap.Sync(ctx, b.settingsPath()); err == nil {
			b.isFolderDurable = true
			return nil
		}
	}
	return b.changeLocked(ctx, func(*settings) {})
}

type Status struct {
	Folder           string
	IsStandardFolder bool
	// OnSameDrive is false for a folder that's known to sync to another place.
	OnSameDrive bool
	Schedule    Schedule
	// TimeZone is empty while the server isn't paired, and so is Clock, which is that zone's.
	TimeZone string
	Clock    []timezone.Span
	// LatestAt is when the records were last backed up, or found to be the same as in the newest backup.
	LatestAt time.Time
	// FileAt is when the newest backup was made.
	FileAt time.Time
	NextAt time.Time
	Busy   bool
	// Problem is why the latest backup failed, or nil.
	Problem      error
	KeyConfirmed bool
}

func (b *Backups) Status(ctx context.Context) (Status, error) {
	household, paired := b.records.Household()
	if !paired {
		return b.statusNow(), nil
	}
	records, err := b.records.Describe(ctx)
	if err != nil {
		return Status{}, err
	}
	return b.StatusFor(household.ID, records), nil
}

// StatusFor is for a caller that has the records open. It doesn't ask Records, which waits for such callers to finish
// when it closes or replaces them.
func (b *Backups) StatusFor(householdID string, records store.Description) Status {
	status := b.statusNow()
	status.TimeZone, status.Clock = records.TimeZone.String(), timezone.Spans(records.TimeZone, b.now())
	status.NextAt = status.Schedule.next(b.now().In(records.TimeZone))
	b.mu.Lock()
	defer b.mu.Unlock()
	status.LatestAt, _ = b.settings.latestOf(householdID)
	if !status.LatestAt.IsZero() {
		status.FileAt = b.settings.Latest.At
	}
	status.Problem = b.discoveryErr
	if b.settings.ArrivalDueFor == householdID {
		status.Problem = b.fallbackErr
		if status.Problem == nil {
			status.Problem = ErrBusy
		}
	}
	if b.failure.householdID == householdID {
		status.Problem = b.failure.err
	}
	for _, stage := range b.unreadStages {
		if stage.householdID == householdID {
			status.Problem = stage.problem
			break
		}
	}
	for _, a := range b.arrivals {
		if a.made.HouseholdID == householdID {
			status.Problem = a.problem
			break
		}
	}
	return status
}

func (b *Backups) statusNow() Status {
	b.mu.Lock()
	current := b.settings
	b.mu.Unlock()
	status := Status{
		Folder: b.folder(current), IsStandardFolder: current.Folder == "", Schedule: current.Schedule,
		Busy: len(b.running) > 0, KeyConfirmed: current.KeyConfirmed,
	}
	status.OnSameDrive = b.isOnSameDrive(status.Folder)
	return status
}

func (b *Backups) folder(s settings) string {
	if s.Folder == "" {
		return b.standardFolder()
	}
	return s.Folder
}

// latestFor is what's known about the newest backup in the chosen folder, or in the standard one if chosen is empty.
func (s *settings) latestFor(chosen string) **latest {
	if s.Folder == chosen {
		return &s.Latest
	}
	return &s.LatestHere
}

// latestOf is when the household's records were last known to be in a backup.
func (s settings) latestOf(householdID string) (at time.Time, ok bool) {
	if s.Latest == nil || s.Latest.HouseholdID != householdID {
		return time.Time{}, false
	}
	if s.Latest.CheckedAt.After(s.Latest.At) {
		return s.Latest.CheckedAt, true
	}
	return s.Latest.At, true
}

// Moved is what became of the backups in the old folder.
type Moved struct {
	// Count is how many are in the new folder for sure.
	Count int
	// LeftIn is the old folder if it still has some, which can be copies of ones that are in the new folder too.
	LeftIn string
}

// SetFolder makes backups go to a folder, or to the standard one if it's empty, after any backup that's running. It moves
// the household's backups there. It doesn't make a backup.
func (b *Backups) SetFolder(ctx context.Context, folder string) (Moved, error) {
	if err := b.start(ctx); err != nil {
		return Moved{}, err
	}
	defer b.finish()
	path := folder
	if folder == "" {
		path = b.standardFolder()
	}
	if !filepath.IsAbs(path) {
		return Moved{}, &Error{FolderMissing, fmt.Errorf("%q isn't a full path", path)}
	}
	path = filepath.Clean(path)
	if path == b.standardFolder() {
		if err := os.MkdirAll(path, 0o700); err != nil {
			return Moved{}, &Error{FolderMissing, err}
		}
	}
	if err := useFolder(ctx, path); err != nil {
		return Moved{}, err
	}
	if folder != "" {
		folder = path
	}
	if isAt(path, b.standardFolder()) {
		folder = ""
	}
	path = b.folder(settings{Folder: folder})
	b.mu.Lock()
	current := b.settings
	b.mu.Unlock()

	// Someone who closes the app meanwhile shouldn't end up with some of them in each folder.
	ctx = context.WithoutCancel(ctx)
	copied, leftIn := b.copyBackups(ctx, current, path)
	wasInPlace := isAt(path, b.folder(current))
	found, hadBackupsOf := b.latestIn(ctx, path, []known{
		{current.Latest, wasInPlace || slices.ContainsFunc(copied, current.Latest.isAt)},
		{current.LatestHere, folder == ""},
	})
	err := b.changeDurably(ctx, func(s *settings) {
		s.Folder, s.Latest, s.HadBackupsOf, s.Since, s.FailedFor = folder, found, hadBackupsOf, b.now().UTC(), ""
	})
	mayComeBack := errors.Is(err, fileswap.ErrNotDurable)
	if err != nil && !mayComeBack {
		// The file can have the new folder anyway, and a restart would use that.
		if err := b.makeFolderDurable(ctx); err != nil {
			slog.Error("keeping the old backup folder", "error", err)
		}
		return Moved{}, err
	}
	b.setResult(ctx, failure{})
	if mayComeBack {
		// After a power cut the server could use the old folder again, so the originals stay.
		slog.Warn("saving the new backup folder", "error", err)
		if len(copied) > 0 {
			leftIn = b.folder(current)
		}
	} else if !deleteAll(ctx, copied) {
		leftIn = b.folder(current)
	}
	b.checkSoon()
	return Moved{Count: len(copied), LeftIn: leftIn}, nil
}

// isAt is false for nil.
func (l *latest) isAt(path string) bool { return l != nil && filepath.Base(path) == l.File }

type known struct {
	latest *latest // can be nil
	// isThere is whether the file in the folder is surely the same one, so that it counts even if there's no time to read it.
	isThere bool
}

// latestIn finds the household's newest backup in a folder that opens, or nil. If that's one of all, it returns that one,
// which more is known about. ofHousehold is the household's id if it has any there, even if none of them opens.
func (b *Backups) latestIn(ctx context.Context, folder string, all []known) (found *latest, ofHousehold string) {
	household, paired := b.records.Household()
	if !paired {
		return nil, ""
	}
	ctx, stop := context.WithTimeout(ctx, findLimit)
	defer stop()
	now := b.now()
	backups, err := list(folder, household.ID, now)
	if err != nil {
		slog.Warn("looking for earlier backups", "error", err)
	}
	keys := b.keys.identities()
	if len(backups) > 0 {
		ofHousehold = household.ID
	}
	for _, backup := range backups {
		if backup.MadeAt.After(now) {
			break
		}
		sum, err := sumOf(ctx, backup.Path, keys...)
		for _, one := range all {
			if one.latest.isAt(backup.Path) && (err == nil && bytes.Equal(sum, one.latest.Sum) || ctx.Err() != nil && one.isThere) {
				return one.latest, ofHousehold
			}
		}
		if err != nil {
			slog.Warn("looking for the newest backup", "error", err)
			continue
		}
		return &latest{
			HouseholdID: household.ID, At: backup.MadeAt, File: filepath.Base(backup.Path), Sum: sum,
		}, ofHousehold
	}
	return nil, ofHousehold
}

// SetSchedule doesn't make a backup, even if the new time was earlier today. Like StatusFor, it doesn't ask Records.
func (b *Backups) SetSchedule(ctx context.Context, schedule Schedule) error {
	if err := schedule.check(); err != nil {
		return err
	}
	return b.change(ctx, func(s *settings) { s.Schedule, s.Since = schedule, b.now().UTC() })
}

func (b *Backups) RecoveryKey() string {
	return b.keys.current().String()
}

func (b *Backups) ConfirmKey(ctx context.Context) error {
	return b.change(ctx, func(s *settings) { s.KeyConfirmed = true })
}

// setResult remembers how a backup went, also after a restart if that can be saved.
func (b *Backups) setResult(ctx context.Context, result failure) {
	b.mu.Lock()
	b.failure = result
	isSaved := b.settings.FailedFor == result.householdID
	b.mu.Unlock()
	if isSaved {
		return
	}
	if err := b.change(ctx, func(s *settings) { s.FailedFor = result.householdID }); err != nil {
		slog.Error("saving how the backup went", "error", err)
	}
}

func (b *Backups) checkSoon() {
	select {
	case b.wake <- struct{}{}:
	default:
	}
}

// Run makes the scheduled backups, and does what apps start, until ctx is done. If the computer was off at the time, it makes one once it's back on.
func (b *Backups) Run(ctx context.Context) error {
	// Looking at the clock every minute, instead of waiting until the time, also works when the computer sleeps.
	ticker := time.NewTicker(checkEvery)
	defer ticker.Stop()
	var retryAt, retryArrivalAt time.Time
	retry := firstRetry
	for {
		// An unavailable local folder must not delay scheduled backups to another drive.
		if !b.now().Before(retryArrivalAt) {
			if err := b.retryArrival(ctx); err != nil && ctx.Err() == nil {
				slog.Error("retrying the incoming backup", "error", err)
				retryArrivalAt = b.now().Add(firstRetry)
			}
		}
		if !b.now().Before(retryAt) && b.isDue(ctx) {
			if err := b.backUpIfDue(ctx); err == nil {
				retry = firstRetry
			} else if ctx.Err() == nil {
				slog.Error("backing up", "error", err, "retryIn", retry)
				retryAt = b.now().Add(retry)
				retry = min(2*retry, maxRetry)
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		case <-b.started:
			b.doTask(ctx)
			// If it failed, a backup is due at once, but trying again right away wouldn't help.
			retryAt = b.now().Add(firstRetry)
		case <-b.wake:
			retryAt, retryArrivalAt, retry = time.Time{}, time.Time{}, firstRetry
		}
	}
}

func (b *Backups) isDue(ctx context.Context) bool {
	household, paired := b.records.Household()
	if !paired {
		return false
	}
	records, err := b.records.Describe(ctx)
	if err != nil {
		slog.Error("finding out if a backup is due", "error", err)
		return false
	}
	if records.IsUntouched {
		return false
	}
	b.mu.Lock()
	current, isFailing := b.settings, household.ID == b.settings.FailedFor || household.ID == b.failure.householdID
	b.mu.Unlock()
	if isFailing || current.ArrivalDueFor == household.ID {
		return true
	}
	now := b.now().In(records.TimeZone)
	made, isMade := current.latestOf(household.ID)
	// Times from the future are from while the clock was wrong.
	isSinceWrong := current.Since.After(now)
	if made.After(now) {
		return true
	}
	if !isMade && (current.StartedFor != household.ID || isSinceWrong) {
		if err := b.change(ctx, func(s *settings) { s.StartedFor, s.Since = household.ID, now.UTC() }); err != nil {
			slog.Error("saving when backups start", "error", err)
		}
		return false
	}
	due := current.Schedule.latest(now)
	return made.Before(due) && (isSinceWrong || current.Since.Before(due))
}

func (b *Backups) start(ctx context.Context) error {
	select {
	case b.running <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (b *Backups) finish() { <-b.running }

// Hold keeps backups and restores from starting until Release. It does nothing and returns false if one is running.
func (b *Backups) Hold() bool {
	select {
	case b.running <- struct{}{}:
		return true
	default:
		return false
	}
}

func (b *Backups) Release() { b.finish() }

// BackUp makes a backup now, after any that's already running. isNew is false if there's no need for one, because the
// records are the same as in the newest backup. If it fails, Run tries again.
func (b *Backups) BackUp(ctx context.Context) (isNew bool, err error) {
	if err := b.start(ctx); err != nil {
		return false, err
	}
	defer b.finish()
	return b.backUp(ctx)
}

func (b *Backups) backUpIfDue(ctx context.Context) error {
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	// Someone may have changed the folder or the schedule while this waited.
	if !b.isDue(ctx) {
		return nil
	}
	_, err := b.backUp(ctx)
	return err
}

func (b *Backups) backUp(ctx context.Context) (isNew bool, err error) {
	household, paired := b.records.Household()
	if !paired {
		return false, errNotPaired
	}
	b.mu.Lock()
	folder := b.settings.Folder
	b.mu.Unlock()
	isNew, err = b.backUpUnlessSame(ctx, household, folder, "")
	switch {
	case ctx.Err() != nil:
	case err == nil:
		b.tidy(ctx, folder)
		b.finishFallback(ctx, household.ID)
		b.setResult(ctx, failure{})
	case errors.Is(err, errNothingSaved):
		b.setResult(ctx, failure{})
	default:
		b.setResult(ctx, failure{household.ID, err})
	}
	return isNew, err
}

// backUpUnlessSame needs a tidy after it, once nobody needs an older backup anymore.
func (b *Backups) backUpUnlessSame(ctx context.Context, household store.Household, chosen string, reason Reason) (isNew bool, err error) {
	records, err := b.records.Describe(ctx)
	if err != nil {
		return false, err
	}
	if records.IsUntouched {
		return false, errNothingSaved
	}
	if chosen != "" {
		if err := recogniseFolder(chosen); err != nil {
			return false, err
		}
		// If a power cut brought back the folder before this one, List wouldn't find this backup.
		if err := b.makeFolderDurable(ctx); err != nil {
			return false, err
		}
	}
	b.mu.Lock()
	current := b.settings
	b.mu.Unlock()
	last, folder := *current.latestFor(chosen), b.folder(settings{Folder: chosen})
	if last == nil || last.HouseholdID != household.ID || last.Records != records.Version ||
		!b.isNewestAndWhole(ctx, folder, last) {
		return true, b.backUpTo(ctx, household, chosen, reason)
	}
	// Reading the file takes a while, and someone can have saved something meanwhile.
	if records, err := b.records.Describe(ctx); err != nil {
		return false, err
	} else if records.Version != last.Records {
		return true, b.backUpTo(ctx, household, chosen, reason)
	}
	checked := *last
	checked.CheckedAt = b.now().UTC()
	if err := b.change(ctx, func(s *settings) { *s.latestFor(chosen) = &checked }); err != nil {
		return false, err
	}
	return false, nil
}

// isNewestAndWhole is false if another computer or an app that syncs the folder put a newer backup there, or changed this
// one, or if it doesn't open with the current key.
func (b *Backups) isNewestAndWhole(ctx context.Context, folder string, last *latest) bool {
	now := b.now()
	backups, err := list(folder, last.HouseholdID, now)
	if err != nil || len(backups) == 0 || !last.isAt(backups[0].Path) || last.At.After(now) {
		return false
	}
	sum, err := sumOf(ctx, backups[0].Path, b.keys.current())
	if err != nil {
		slog.Warn("checking the newest backup", "error", err)
		return false
	}
	return bytes.Equal(sum, last.Sum)
}

// sumOf opens the backup and returns the SHA-256 of the database in it.
func sumOf(ctx context.Context, path string, keys ...age.Identity) ([]byte, error) {
	file, err := openBackup(path)
	if err != nil {
		return nil, err
	}
	digest := sha256.New()
	if err := errors.Join(decrypt(ctx, file, digest, keys...), file.Close()); err != nil {
		return nil, err
	}
	return digest.Sum(nil), nil
}

// BackUpBeforeUpdate makes a backup in the standard folder. It does nothing if there's nothing to lose
// yet, or if the newest one there has the same records.
func (b *Backups) BackUpBeforeUpdate(ctx context.Context) error {
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	household, paired := b.records.Household()
	if !paired {
		return nil
	}
	_, err := b.backUpUnlessSame(ctx, household, "", BeforeUpdate)
	if errors.Is(err, errNothingSaved) {
		return nil
	}
	if err == nil {
		b.tidy(ctx, "")
	}
	return err
}

func (b *Backups) backUpTo(ctx context.Context, household store.Household, chosen string, reason Reason) error {
	if chosen == "" {
		if err := os.MkdirAll(b.standardFolder(), 0o700); err != nil {
			return folderError(err)
		}
	}
	made, err := b.write(ctx, household, b.folder(settings{Folder: chosen}), reason)
	if err != nil {
		return err
	}
	return b.remember(ctx, chosen, made)
}

func (b *Backups) remember(ctx context.Context, chosen string, made *latest) error {
	remember := func(s *settings) { *s.latestFor(chosen) = made }
	if err := b.change(ctx, remember); err != nil {
		// Without this, each new try would make another file.
		b.mu.Lock()
		remember(&b.settings)
		b.mu.Unlock()
		return err
	}
	slog.Info("backed up")
	return nil
}

// tidy deletes old backups from the chosen folder, or from the standard one if chosen is empty. Call it after
// backUpUnlessSame. It only logs problems, because the newest backup is fine without it.
func (b *Backups) tidy(ctx context.Context, chosen string) {
	b.mu.Lock()
	newest := *b.settings.latestFor(chosen)
	b.mu.Unlock()
	if err := prune(ctx, b.folder(settings{Folder: chosen}), newest, b.now()); err != nil {
		slog.Warn("deleting old backups", "error", err)
	}
}

func (b *Backups) write(ctx context.Context, household store.Household, folder string, reason Reason) (*latest, error) {
	work, done, err := b.workspace(ctx)
	if err != nil {
		return nil, err
	}
	defer done()

	// Before the copy, so that a change in between counts as one since this backup.
	records, err := b.records.Describe(ctx)
	if err != nil {
		return nil, err
	}
	at := b.now().UTC().Truncate(time.Microsecond)
	if err := b.records.Snapshot(ctx, work); err != nil {
		return nil, folderError(fmt.Errorf("copying the records: %w", err))
	}
	if current, paired := b.records.Household(); !paired || current.ID != household.ID {
		return nil, errors.New("the server got another household during the backup")
	}
	return b.saveSnapshot(ctx, household.ID, records.Version, work, folder, reason, at)
}

func (b *Backups) saveSnapshot(ctx context.Context, householdID, version, work, folder string, reason Reason, at time.Time) (*latest, error) {
	path := filepath.Join(folder, fileName(householdID, at, reason))
	sum, err := seal(ctx, work, path, b.keys.current())
	if err != nil {
		return nil, folderError(err)
	}
	return &latest{
		HouseholdID: householdID, At: at, File: filepath.Base(path), Records: version, Sum: sum,
	}, nil
}

// workspace gives a path for an unencrypted copy. Call done to delete it.
func (b *Backups) workspace(ctx context.Context) (path string, done func(), err error) {
	folder, err := os.MkdirTemp(b.workFolder(), "")
	if err != nil {
		return "", nil, folderError(err)
	}
	return filepath.Join(folder, "records.db"), func() {
		if err := fileswap.RemoveAll(context.WithoutCancel(ctx), folder); err != nil {
			slog.Error("deleting an unencrypted copy of the records", "error", err)
		}
	}, nil
}

// List returns this household's backups in the chosen folder and the standard one, newest first.
// If one of two folders is unavailable it still returns backups in the other.
func (b *Backups) List() ([]Backup, error) {
	household, paired := b.records.Household()
	if !paired {
		return nil, errNotPaired
	}
	backups, _, err := b.ListFor(context.Background(), household.ID)
	return backups, err
}

// ListFor is List for a caller that has the records open, like StatusFor. isWhole is false if
// either folder didn't open soon, or the chosen folder may not be the right one.
func (b *Backups) ListFor(ctx context.Context, householdID string) (backups []Backup, isWhole bool, err error) {
	b.mu.Lock()
	chosen := b.settings.Folder
	b.mu.Unlock()
	now := b.now()
	backups, localErr := list(b.standardFolder(), householdID, now)
	if chosen == "" || chosen == b.standardFolder() {
		if errors.Is(localErr, fs.ErrNotExist) {
			// Windows can also report a missing path when the folder is a regular file.
			if _, statErr := os.Stat(b.standardFolder()); errors.Is(statErr, fs.ErrNotExist) {
				return nil, true, nil
			}
		}
		return backups, localErr == nil, localErr
	}
	more, err := b.listSoon(ctx, chosen, householdID, now)
	if localErr != nil {
		if err != nil && len(more) == 0 {
			return nil, false, errors.Join(localErr, err)
		}
		slog.Warn("listing local backups", "error", localErr)
	}
	if err != nil {
		slog.Warn("listing backups", "error", err)
	}
	for _, one := range more {
		// Someone may have copied them from one folder to the other.
		if !slices.ContainsFunc(backups, func(other Backup) bool { return other.ID() == one.ID() }) {
			backups = append(backups, one)
		}
	}
	newestFirst(backups, now)
	return backups, localErr == nil && err == nil, nil
}

// listSoon gives up on a drive that doesn't answer. It can return backups and an error, if the folder may not be the right
// one.
func (b *Backups) listSoon(ctx context.Context, folder, householdID string, now time.Time) ([]Backup, error) {
	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	return soon(ctx, &b.slow, "list "+householdID+" "+folder, func() ([]Backup, error) {
		backups, err := list(folder, householdID, now)
		if err == nil {
			err = recogniseFolder(folder)
		}
		return backups, err
	})
}

// Inspect opens a backup and checks it. key is only needed if it was made with a recovery key that this server never had,
// or if it has another household's records. Then it shows that they belong to whoever is asking.
func (b *Backups) Inspect(ctx context.Context, path, key string) (store.Contents, error) {
	if err := b.start(ctx); err != nil {
		return store.Contents{}, err
	}
	defer b.finish()
	work, done, err := b.workspace(ctx)
	if err != nil {
		return store.Contents{}, err
	}
	defer done()
	return b.prepare(ctx, path, key, work)
}

// Restore replaces the household's records with the ones in a backup. The records it replaces go into a backup in the
// standard folder first.
func (b *Backups) Restore(ctx context.Context, path, key string) error {
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	_, err := b.restore(ctx, path, key)
	return err
}

// restore is for a caller that has started. replaced is the backup that has the records from before, or nil
// if there were none.
func (b *Backups) restore(ctx context.Context, path, key string) (replaced *Backup, err error) {
	work, done, err := b.workspace(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	if _, err := b.prepare(ctx, path, key, work); err != nil {
		return nil, err
	}
	if err := b.records.Replace(ctx, work, func() error {
		household, paired := b.records.Household()
		if !paired {
			return errNotPaired
		}
		_, err := b.backUpUnlessSame(ctx, household, "", BeforeRestore)
		if errors.Is(err, errNothingSaved) {
			return nil
		}
		if err != nil {
			return fmt.Errorf("backing up the records that would be replaced: %w", err)
		}
		b.mu.Lock()
		newest := *b.settings.latestFor("")
		b.mu.Unlock()
		_, reason, _ := parseName(newest.File, household.ID)
		replaced = &Backup{
			Path: filepath.Join(b.standardFolder(), newest.File), MadeAt: newest.At, Reason: reason,
		}
		return nil
	}); err != nil {
		return nil, err
	}
	slog.Info("restored a backup")
	if replaced != nil {
		b.tidy(ctx, "")
	}
	return replaced, nil
}

func (b *Backups) prepare(ctx context.Context, path, key, work string) (store.Contents, error) {
	household, paired := b.records.Household()
	if !paired {
		return store.Contents{}, errNotPaired
	}
	if !filepath.IsAbs(path) {
		return store.Contents{}, &Error{BackupMissing, fmt.Errorf("%q isn't a full path", path)}
	}
	err := Open(ctx, path, work, b.keys.identities()...)
	var contents store.Contents
	if err == nil {
		contents, err = store.PrepareRestored(ctx, work, household, false)
		err = contentsError(err)
	}
	if problem := ProblemOf(err); key == "" || problem != WrongKey && problem != OtherHousehold {
		return contents, folderError(err)
	}

	typed, err := parseKey(key)
	if err != nil {
		return store.Contents{}, err
	}
	if err := os.Remove(work); err != nil {
		return store.Contents{}, err
	}
	if err := Open(ctx, path, work, typed); err != nil {
		return store.Contents{}, folderError(err)
	}
	contents, err = store.PrepareRestored(ctx, work, household, true)
	return contents, contentsError(err)
}
