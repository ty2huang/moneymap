package backup

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"slices"
)

// ErrBusy is for a task that can't start because another one is still running.
var ErrBusy = errors.New("a backup or restore that an app started is still running")

// Task is a backup or restore that an app started. Run does it, so that it goes on when a restore disconnects the app.
type Task struct {
	ID          string
	HouseholdID string
	// Restore is the ID of the backup to restore, or empty to make one.
	Restore string
	IsDone  bool
	// Err is why it failed. Nil until it's done, and if it worked.
	Err error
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
	// This never blocks: there's room for one, and Run took the last one before it was done.
	b.started <- task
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

func (b *Backups) do(ctx context.Context, task Task) {
	var err error
	if household, paired := b.records.Household(); !paired || household.ID != task.HouseholdID {
		err = errNotPaired
	} else if task.Restore == "" {
		err = b.BackUp(ctx)
	} else {
		err = b.restoreByID(ctx, task)
	}
	if ctx.Err() != nil {
		return
	}
	if err != nil {
		slog.Error("doing what an app asked for", "restoring", task.Restore != "", "error", err)
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	task.IsDone, task.Err = true, err
	b.task = &task
}

// restoreByID only looks among the backups that List finds, so an app can't name any other file.
func (b *Backups) restoreByID(ctx context.Context, task Task) error {
	backups, _, err := b.ListFor(ctx, task.HouseholdID)
	if err != nil {
		return err
	}
	at := slices.IndexFunc(backups, func(one Backup) bool { return one.ID() == task.Restore })
	if at < 0 {
		return &Error{BackupMissing, fmt.Errorf("there's no backup %q", task.Restore)}
	}
	return b.Restore(ctx, backups[at].Path, "")
}

// ID is the same for as long as the backup exists, and doesn't say where it is.
func (b Backup) ID() string { return filepath.Base(b.Path) }
