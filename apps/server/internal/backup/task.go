package backup

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"
	"time"
)

// startWithin keeps a restore from replacing newer records if Run only gets to it much later, such as after a drive
// didn't answer for hours.
const startWithin = time.Minute

// ErrBusy is for a task that can't start because of another backup or restore.
var ErrBusy = errors.New("another backup or restore is still running")

// Task is a backup or restore that an app started. Run does it, so that it goes on when a restore disconnects the app.
type Task struct {
	ID          string
	HouseholdID string
	// Restore is the ID of the backup to restore, or empty to make one.
	Restore string
	IsDone  bool
	// Err is why it failed. Nil until it's done, and if it worked.
	Err error
	// IsUnchanged is whether no new backup was made, because the records are the same as in the newest.
	IsUnchanged bool
	// Replaced is the backup that has the records that a restore replaced, or nil if there were none.
	Replaced *Backup

	isTaken bool // by Run
}

// Start has Run do a task. It does nothing if the latest one has the same ID.
func (b *Backups) Start(task Task) error {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.task != nil && b.task.ID == task.ID && b.task.HouseholdID == task.HouseholdID {
		return nil
	}
	if b.task != nil && !b.task.IsDone {
		return ErrBusy
	}
	b.task = &task
	select {
	case b.started <- struct{}{}:
	default:
	}
	time.AfterFunc(b.startWithin, func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		if !task.isTaken {
			task.IsDone, task.Err = true, ErrBusy
		}
	})
	return nil
}

// LatestTask returns nil if the household has had none since the server started.
func (b *Backups) LatestTask(householdID string) *Task {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.task == nil || b.task.HouseholdID != householdID {
		return nil
	}
	task := *b.task
	return &task
}

// takeTask returns nil if there's none to do.
func (b *Backups) takeTask() *Task {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.task == nil || b.task.isTaken || b.task.IsDone {
		return nil
	}
	b.task.isTaken = true
	return b.task
}

func (b *Backups) doTask(ctx context.Context) {
	if err := b.start(ctx); err != nil {
		return
	}
	defer b.finish()
	// Only now, so that it can still be given up while something else runs.
	task := b.takeTask()
	if task == nil {
		return
	}
	var isUnchanged bool
	var replaced *Backup
	var err error
	if household, paired := b.records.Household(); !paired || household.ID != task.HouseholdID {
		err = errNotPaired
	} else if task.Restore == "" {
		var isNew bool
		isNew, err = b.backUp(ctx)
		isUnchanged = err == nil && !isNew
	} else {
		replaced, err = b.restoreByID(ctx, *task)
	}
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		slog.Error("doing what an app asked for", "restoring", task.Restore != "", "error", err)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	task.IsDone, task.Err, task.IsUnchanged, task.Replaced = true, err, isUnchanged, replaced
}

// restoreByID only looks among the backups that List finds, so an app can't name any other file.
func (b *Backups) restoreByID(ctx context.Context, task Task) (replaced *Backup, err error) {
	backups, _, err := b.ListFor(ctx, task.HouseholdID)
	if err != nil {
		return nil, err
	}
	at := slices.IndexFunc(backups, func(one Backup) bool { return one.ID() == task.Restore })
	if at < 0 {
		return nil, &Error{BackupMissing, fmt.Errorf("there's no backup %q", task.Restore)}
	}
	return b.restore(ctx, backups[at].Path, "")
}

// ID is the same for as long as the backup exists, and doesn't say where it is.
func (b Backup) ID() string { return filepath.Base(b.Path) }
