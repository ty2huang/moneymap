// Package backup keeps encrypted copies of the household's records in a folder that someone chooses, and restores them.
package backup

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"filippo.io/age"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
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

	mu       sync.Mutex
	settings settings
	keys     *keys
	problem  error // why the latest backup failed
	drive    *driveCheck
	task     *Task // the latest one, or nil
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
	// StartedFor is a household's id.
	StartedFor string `json:"startedFor,omitempty"`
}

type latest struct {
	HouseholdID string    `json:"householdId"`
	At          time.Time `json:"at"`
	File        string    `json:"file"`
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
	for _, folder := range []string{b.standardFolder(), b.workFolder()} {
		if err := os.MkdirAll(folder, 0o700); err != nil {
			return nil, err
		}
	}
	if b.keys, err = loadKeys(ctx, filepath.Join(dir, "recovery-keys.txt")); err != nil {
		return nil, err
	}
	data, err := os.ReadFile(b.settingsPath())
	if errors.Is(err, fs.ErrNotExist) {
		return b, nil
	}
	if err != nil {
		return nil, err
	}
	if err := json.Unmarshal(data, &b.settings); err != nil {
		return nil, fmt.Errorf("%s: %w", b.settingsPath(), err)
	}
	return b, nil
}

func (b *Backups) settingsPath() string   { return filepath.Join(b.dir, "backup-settings.json") }
func (b *Backups) standardFolder() string { return filepath.Join(b.dir, "backups") }

// workFolder is for unencrypted copies, which are deleted right after use.
func (b *Backups) workFolder() string { return filepath.Join(b.dir, "backup-work") }

// Use sets the records to back up. Call it once, before anything but New.
func (b *Backups) Use(records Records) { b.records = records }

func (b *Backups) change(ctx context.Context, do func(*settings)) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	next := b.settings
	do(&next)
	data, err := json.MarshalIndent(next, "", "  ")
	if err != nil {
		return err
	}
	if err := fileswap.Write(ctx, b.settingsPath(), data); err != nil {
		return err
	}
	b.settings = next
	return nil
}

type Status struct {
	Folder           string
	IsStandardFolder bool
	// OnSameDrive is false for a folder that's known to sync to another place.
	OnSameDrive bool
	Schedule    Schedule
	TimeZone    string // empty while the server isn't paired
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
	status.TimeZone = records.TimeZone.String()
	status.NextAt = status.Schedule.next(b.now().In(records.TimeZone))
	b.mu.Lock()
	defer b.mu.Unlock()
	status.LatestAt, _ = b.settings.latestOf(householdID)
	if !status.LatestAt.IsZero() {
		status.FileAt = b.settings.Latest.At
	}
	return status
}

func (b *Backups) statusNow() Status {
	b.mu.Lock()
	current, problem := b.settings, b.problem
	b.mu.Unlock()
	status := Status{
		Folder: b.folder(current), IsStandardFolder: current.Folder == "", Schedule: current.Schedule,
		Busy: len(b.running) > 0, Problem: problem, KeyConfirmed: current.KeyConfirmed,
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

// SetFolder makes backups go to a folder, or to the standard one if it's empty, after any backup that's running. It moves
// the household's backups there. leftIn is the old folder if some couldn't be moved. It doesn't make a backup.
func (b *Backups) SetFolder(ctx context.Context, folder string) (leftIn string, err error) {
	if err := b.start(ctx); err != nil {
		return "", err
	}
	defer b.finish()
	if folder != "" {
		if !filepath.IsAbs(folder) {
			return "", &Error{FolderMissing, fmt.Errorf("%q isn't a full path", folder)}
		}
		folder = filepath.Clean(folder)
		if err := useFolder(ctx, folder); err != nil {
			return "", err
		}
		if isAt(folder, b.standardFolder()) {
			folder = ""
		}
	}
	// Someone who closes the app meanwhile shouldn't end up with some of them in each folder.
	ctx = context.WithoutCancel(ctx)
	b.mu.Lock()
	current := b.settings
	b.mu.Unlock()
	to := b.folder(settings{Folder: folder})
	leftIn = b.moveBackups(ctx, current, to)
	found := b.latestIn(to)
	if err := b.change(ctx, func(s *settings) {
		// What's known about the one that's already there or was moved stays.
		if found == nil || s.Latest == nil || found.File != s.Latest.File {
			s.Latest = found
		}
		s.Folder, s.Since = folder, b.now().UTC()
	}); err != nil {
		return "", err
	}
	b.setProblem(nil)
	b.checkSoon()
	return leftIn, nil
}

// latestIn finds the household's newest backup in a folder, or nil.
func (b *Backups) latestIn(folder string) *latest {
	household, paired := b.records.Household()
	if !paired {
		return nil
	}
	now := b.now()
	backups, err := list(folder, household.ID, now)
	if err != nil {
		slog.Warn("looking for earlier backups", "error", err)
	}
	if len(backups) == 0 || backups[0].MadeAt.After(now) {
		return nil
	}
	return &latest{
		HouseholdID: household.ID, At: backups[0].MadeAt, File: filepath.Base(backups[0].Path),
	}
}

// SetSchedule doesn't make a backup, even if the new time was earlier today. Like StatusFor, it doesn't ask Records.
func (b *Backups) SetSchedule(ctx context.Context, schedule Schedule) error {
	if err := schedule.check(); err != nil {
		return err
	}
	return b.change(ctx, func(s *settings) { s.Schedule, s.Since = schedule, b.now().UTC() })
}

func (b *Backups) RecoveryKey() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.keys.current().String()
}

func (b *Backups) ConfirmKey(ctx context.Context) error {
	return b.change(ctx, func(s *settings) { s.KeyConfirmed = true })
}

func (b *Backups) setProblem(problem error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.problem = problem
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
	var retryAt time.Time
	retry := firstRetry
	for {
		if !b.now().Before(retryAt) && b.isDue(ctx) {
			if _, err := b.BackUp(ctx); err == nil {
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
		case <-b.wake:
			retryAt, retry = time.Time{}, firstRetry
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
	b.mu.Lock()
	current, isFailing := b.settings, b.problem != nil
	b.mu.Unlock()
	if isFailing {
		return true
	}
	if records.IsUntouched {
		// A new computer has none until someone restores a backup, and an empty one would be offered before those.
		return false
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
	b.mu.Lock()
	folder := b.settings.Folder
	b.mu.Unlock()

	isNew, err = b.backUpUnlessSame(ctx, folder)
	if ctx.Err() != nil || errors.Is(err, errNotPaired) {
		return isNew, err
	}
	b.setProblem(err)
	return isNew, err
}

func (b *Backups) backUpUnlessSame(ctx context.Context, chosen string) (isNew bool, err error) {
	if chosen != "" {
		if err := recogniseFolder(chosen); err != nil {
			return false, err
		}
	}
	household, paired := b.records.Household()
	if !paired {
		return false, errNotPaired
	}
	records, err := b.records.Describe(ctx)
	if err != nil {
		return false, err
	}
	b.mu.Lock()
	current, key := b.settings, b.keys.current()
	b.mu.Unlock()
	last, now := current.Latest, b.now().UTC()
	if current.Folder != chosen || last == nil || last.HouseholdID != household.ID || last.Records != records.Version ||
		last.At.After(now) || !last.opensIn(ctx, b.folder(current), key) {
		return true, b.backUpTo(ctx, chosen)
	}
	return false, b.change(ctx, func(s *settings) {
		if s.Latest == last {
			checked := *last
			checked.CheckedAt = now
			s.Latest = &checked
		}
	})
}

// opensIn reads the whole backup, because a drive can damage it without a sign.
func (l *latest) opensIn(ctx context.Context, folder string, key age.Identity) bool {
	file, err := openBackup(filepath.Join(folder, l.File))
	if err == nil {
		err = errors.Join(decrypt(ctx, file, io.Discard, key), file.Close())
	}
	if err != nil {
		slog.Warn("checking the newest backup", "error", err)
	}
	return err == nil
}

// BackUpHere makes a backup in the standard folder, which is always there, for before something risky. It does nothing if
// there's nothing to lose yet, or if backups go to that folder and the newest one has the same records.
func (b *Backups) BackUpHere(ctx context.Context) error {
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	if _, paired := b.records.Household(); !paired {
		return nil
	}
	if records, err := b.records.Describe(ctx); err != nil || records.IsUntouched {
		return err
	}
	_, err := b.backUpUnlessSame(ctx, "")
	return err
}

func (b *Backups) backUpTo(ctx context.Context, chosen string) error {
	folder := chosen
	if chosen == "" {
		folder = b.standardFolder()
	}
	made, err := b.write(ctx, folder, "")
	if err != nil {
		return err
	}
	if err := b.change(ctx, func(s *settings) {
		if s.Folder == chosen {
			s.Latest = made
		}
	}); err != nil {
		return err
	}
	slog.Info("backed up")
	b.tidy(ctx, folder, made)
	return nil
}

// tidy deletes old backups from the folder that made was just written to. It only logs problems, because that one is fine
// without it.
func (b *Backups) tidy(ctx context.Context, folder string, made *latest) {
	if records, err := b.records.Describe(ctx); err != nil || records.IsUntouched {
		// A new computer's empty backup can't stand in for the ones that someone may still want to restore on it.
		return
	}
	// Not with the time now: if the clock was just put back, the new backup would count as one from the future, which go first.
	if err := prune(ctx, folder, made.HouseholdID, made.At); err != nil {
		slog.Warn("deleting old backups", "error", err)
	}
}

func (b *Backups) write(ctx context.Context, folder, mark string) (*latest, error) {
	household, paired := b.records.Household()
	if !paired {
		return nil, errNotPaired
	}
	work, done, err := b.workspace(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	b.mu.Lock()
	key := b.keys.current()
	b.mu.Unlock()

	// Before the copy, so that a change in between counts as one since this backup.
	records, err := b.records.Describe(ctx)
	if err != nil {
		return nil, err
	}
	at := b.now().UTC().Truncate(time.Second)
	if err := b.records.Snapshot(ctx, work); err != nil {
		return nil, folderError(fmt.Errorf("copying the records: %w", err))
	}
	path := filepath.Join(folder, fileName(household.ID, at, mark))
	if err := seal(ctx, work, path, key); err != nil {
		return nil, folderError(err)
	}
	return &latest{
		HouseholdID: household.ID, At: at, File: filepath.Base(path), Records: records.Version,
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

// List returns this household's backups in the chosen folder and the standard one, newest first. It leaves out a folder
// that it can't open.
func (b *Backups) List() ([]Backup, error) {
	household, paired := b.records.Household()
	if !paired {
		return nil, errNotPaired
	}
	backups, _, err := b.ListFor(context.Background(), household.ID)
	return backups, err
}

// ListFor is List for a caller that has the records open, like StatusFor. isWhole is false if the chosen folder didn't
// open soon, or may not be the right one.
func (b *Backups) ListFor(ctx context.Context, householdID string) (backups []Backup, isWhole bool, err error) {
	b.mu.Lock()
	chosen := b.settings.Folder
	b.mu.Unlock()
	now := b.now()
	if backups, err = list(b.standardFolder(), householdID, now); err != nil {
		return nil, false, err
	}
	if chosen == "" || chosen == b.standardFolder() {
		return backups, true, nil
	}
	more, err := listSoon(ctx, chosen, householdID, now)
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
	return backups, err == nil, nil
}

// listSoon gives up on a drive that doesn't answer, because reading a folder can't be cancelled. It can return backups
// and an error, if the folder may not be the right one.
func listSoon(ctx context.Context, folder, householdID string, now time.Time) ([]Backup, error) {
	ctx, cancel := context.WithTimeout(ctx, listTimeout)
	defer cancel()
	type result struct {
		backups []Backup
		err     error
	}
	listed := make(chan result, 1)
	go func() {
		backups, err := list(folder, householdID, now)
		if err == nil {
			err = recogniseFolder(folder)
		}
		listed <- result{backups, err}
	}()
	select {
	case found := <-listed:
		return found.backups, found.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Inspect opens a backup and checks it. key is only needed if it was made with a recovery key that this server never had.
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
	contents, _, err := b.prepare(ctx, path, key, work)
	return contents, err
}

// Restore replaces the household's records with the ones in a backup. The records it replaces go into a backup in the
// standard folder first.
func (b *Backups) Restore(ctx context.Context, path, key string) error {
	if err := b.start(ctx); err != nil {
		return err
	}
	defer b.finish()
	work, done, err := b.workspace(ctx)
	if err != nil {
		return err
	}
	defer done()
	_, typed, err := b.prepare(ctx, path, key, work)
	if err != nil {
		return err
	}
	if typed != nil {
		b.mu.Lock()
		err := b.keys.add(ctx, typed)
		b.mu.Unlock()
		if err != nil {
			return err
		}
		if err := b.ConfirmKey(ctx); err != nil {
			return err
		}
	}
	var replaced *latest
	if err := b.records.Replace(ctx, work, func() error {
		records, err := b.records.Describe(ctx)
		if err == nil && !records.IsUntouched {
			replaced, err = b.write(ctx, b.standardFolder(), beforeRestore)
		}
		if err != nil {
			return fmt.Errorf("backing up the records that would be replaced: %w", err)
		}
		return nil
	}); err != nil {
		return err
	}
	slog.Info("restored a backup")
	if replaced != nil {
		b.tidy(ctx, b.standardFolder(), replaced)
	}
	return nil
}

// prepare returns the typed key if that's the one that opened the backup.
func (b *Backups) prepare(ctx context.Context, path, key, work string) (store.Contents, *age.HybridIdentity, error) {
	household, paired := b.records.Household()
	if !paired {
		return store.Contents{}, nil, errNotPaired
	}
	if !filepath.IsAbs(path) {
		return store.Contents{}, nil, &Error{BackupMissing, fmt.Errorf("%q isn't a full path", path)}
	}
	b.mu.Lock()
	var own []age.Identity
	for _, one := range b.keys.all {
		own = append(own, one)
	}
	b.mu.Unlock()

	var typed *age.HybridIdentity
	err := Open(ctx, path, work, own...)
	if ProblemOf(err) == WrongKey && key != "" {
		if typed, err = parseKey(key); err != nil {
			return store.Contents{}, nil, err
		}
		if err := os.Remove(work); err != nil {
			return store.Contents{}, nil, err
		}
		err = Open(ctx, path, work, typed)
	}
	if err != nil {
		return store.Contents{}, nil, folderError(err)
	}
	contents, err := store.PrepareRestored(ctx, work, household)
	return contents, typed, contentsError(err)
}
