package live

import (
	"context"
	"errors"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var errOwnersOnly = errors.New("only owners can do this")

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
	}
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_ServerStatus{ServerStatus: status}})
	return nil
}
