package live

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var (
	errOwnersOnly = errors.New("only owners can do this")
	errBadTaskID  = errors.New("the task's id isn't a UUID")
)

func (h *Hub) setBackupSchedule(ctx context.Context, m member.Member, schedule *homev1.BackupSchedule) error {
	if m.Role != homev1.Role_ROLE_OWNER {
		return errOwnersOnly
	}
	return h.backups.SetSchedule(ctx, backup.Schedule{
		Weekly: schedule.GetWeekly(), Weekday: time.Weekday(schedule.GetWeekday()), Hour: int(schedule.GetHour()),
	})
}

func (s *session) sendServerStatus(ctx context.Context, m member.Member, requestID uint32) error {
	records, err := s.hub.store.Describe(ctx)
	if err != nil {
		return err
	}
	backups := s.hub.backups.StatusFor(m.HouseholdID, records)
	status := &homev1.ServerStatus{
		Version:  s.hub.version,
		TimeZone: backups.TimeZone,
		BackupSchedule: &homev1.BackupSchedule{
			Weekly: backups.Schedule.Weekly, Weekday: uint32(backups.Schedule.Weekday), Hour: uint32(backups.Schedule.Hour),
		},
		BackupOnSameDrive: backups.OnSameDrive,
		BackupFailing:     backups.Problem != nil,
	}
	if !backups.LatestAt.IsZero() {
		status.LastBackupAt = timestamppb.New(backups.LatestAt)
	}
	if m.Role == homev1.Role_ROLE_OWNER {
		status.BackupFolder = backups.Folder
		status.CanManageBackups = true
		status.BackupTask = describeTask(s.hub.backups.LatestTask(m.HouseholdID))
	}
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_ServerStatus{ServerStatus: status}})
	return nil
}

var taskProblems = map[backup.Problem]homev1.BackupTask_Problem{
	backup.FolderMissing:    homev1.BackupTask_PROBLEM_FOLDER_MISSING,
	backup.FolderNotAllowed: homev1.BackupTask_PROBLEM_FOLDER_NOT_ALLOWED,
	backup.FolderUnknown:    homev1.BackupTask_PROBLEM_FOLDER_UNRECOGNISED,
	backup.DiskFull:         homev1.BackupTask_PROBLEM_DISK_FULL,
	backup.BackupMissing:    homev1.BackupTask_PROBLEM_BACKUP_MISSING,
	backup.BackupNotAllowed: homev1.BackupTask_PROBLEM_BACKUP_NOT_ALLOWED,
	backup.Damaged:          homev1.BackupTask_PROBLEM_BACKUP_DAMAGED,
	backup.WrongKey:         homev1.BackupTask_PROBLEM_WRONG_KEY,
	backup.NewerVersion:     homev1.BackupTask_PROBLEM_NEWER_VERSION,
	backup.MovingOut:        homev1.BackupTask_PROBLEM_MOVING_OUT,
	backup.NothingSaved:     homev1.BackupTask_PROBLEM_NOTHING_SAVED,
}

func describeTask(task *backup.Task) *homev1.BackupTask {
	switch {
	case task == nil:
		return nil
	case !task.IsDone:
		return &homev1.BackupTask{Id: task.ID, State: homev1.BackupTask_STATE_RUNNING}
	case errors.Is(task.Err, backup.ErrBusy):
		return &homev1.BackupTask{Id: task.ID, State: homev1.BackupTask_STATE_FAILED, Problem: homev1.BackupTask_PROBLEM_BUSY}
	case task.Err != nil:
		return &homev1.BackupTask{
			Id: task.ID, State: homev1.BackupTask_STATE_FAILED, Problem: taskProblems[backup.ProblemOf(task.Err)],
		}
	}
	done := &homev1.BackupTask{Id: task.ID, State: homev1.BackupTask_STATE_DONE, Unchanged: task.IsUnchanged}
	if task.Replaced != nil {
		done.Replaced = describeBackup(*task.Replaced)
	}
	return done
}

func describeBackup(one backup.Backup) *homev1.Backup {
	return &homev1.Backup{
		Id: one.ID(), MadeAt: timestamppb.New(one.MadeAt),
		BeforeRestore: one.Reason == backup.BeforeRestore, BeforeUpdate: one.Reason == backup.BeforeUpdate,
	}
}

// startTask starts a restore, or a backup if backupID is empty.
func (h *Hub) startTask(m member.Member, taskID, backupID string) error {
	if m.Role != homev1.Role_ROLE_OWNER {
		return errOwnersOnly
	}
	if uuid.Validate(taskID) != nil {
		return errBadTaskID
	}
	slog.Info("a member asked for a backup or a restore", "member", m.UserID, "restoring", backupID)
	return h.backups.Start(backup.Task{ID: taskID, HouseholdID: m.HouseholdID, Restore: backupID})
}

func (s *session) listBackups(ctx context.Context, m member.Member, requestID uint32) error {
	if m.Role != homev1.Role_ROLE_OWNER {
		return errOwnersOnly
	}
	s.answers.Go(func() {
		backups, isWhole, err := s.hub.backups.ListFor(ctx, m.HouseholdID)
		if err != nil {
			slog.Error("listing backups for an app", "error", err)
			s.sendError(requestID, homev1.Error_CODE_INTERNAL, "")
			return
		}
		response := &homev1.ListBackupsResponse{FolderMissing: !isWhole}
		for _, one := range backups {
			response.Backups = append(response.Backups, describeBackup(one))
		}
		s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Backups{Backups: response}})
	})
	return nil
}
