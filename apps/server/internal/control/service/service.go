// Package service answers the calls of a control.Client. What each one does is in the contract, in control.proto.
package service

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/durationpb"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/update"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
	"github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1/controlv1connect"
)

type Options struct {
	Backups      *backup.Backups
	Version      string
	ComputerName string
	SecurityCode string // empty in local mode
	IsPaired     func() bool
	IsMovingIn   func() bool
	// MoveCode is empty unless an owner has to type it before the household can move here.
	MoveCode func() string
	// These are nil in local mode, which has no cloud.
	WebOrigin    func() string
	WatchPairing func() cloud.Status
	IsConnected  func() bool
	// Updates is nil if this server can't update itself.
	Updates *update.Updates
	// These are nil in local mode, which doesn't check devices.
	Recovery      *recovery.Recovery
	ChecksDevices func() bool
	// Stop has the server stop soon, and stay stopped.
	Stop func() error
}

func NewHandler(o Options) http.Handler {
	mux := http.NewServeMux()
	mux.Handle(controlv1connect.NewControlServiceHandler(service{o}, connect.WithInterceptors(connect.UnaryInterceptorFunc(explain))))
	return mux
}

// explain turns the errors that a person can do something about into ones that say which they are.
func explain(next connect.UnaryFunc) connect.UnaryFunc {
	return func(ctx context.Context, request connect.AnyRequest) (connect.AnyResponse, error) {
		response, err := next(ctx, request)
		if err == nil || ctx.Err() != nil {
			return response, err
		}
		if explained := (*connect.Error)(nil); errors.As(err, &explained) {
			return nil, explained
		}
		if errors.Is(err, backup.ErrBadSchedule) {
			return nil, connect.NewError(connect.CodeInvalidArgument, err)
		}
		kind := backup.ProblemOf(err)
		if kind == controlv1.Problem_KIND_UNSPECIFIED {
			slog.Error("answering a program on this computer", "error", err)
			return nil, connect.NewError(connect.CodeInternal, err)
		}
		return nil, withProblem(err, kind)
	}
}

func withProblem(err error, kind controlv1.Problem_Kind) error {
	explained := connect.NewError(connect.CodeFailedPrecondition, err)
	detail, detailErr := connect.NewErrorDetail(&controlv1.Problem{Kind: kind})
	if detailErr != nil {
		return detailErr
	}
	explained.AddDetail(detail)
	return explained
}

type service struct{ options Options }

func (s service) GetStatus(ctx context.Context, request *controlv1.GetStatusRequest) (*controlv1.GetStatusResponse, error) {
	backups, err := s.backupStatus(ctx)
	if err != nil {
		return nil, err
	}
	status := &controlv1.GetStatusResponse{
		Version: s.options.Version, ComputerName: s.options.ComputerName,
		SecurityCode: s.options.SecurityCode, Paired: s.options.IsPaired(), MovingIn: s.options.IsMovingIn(), MoveCode: s.options.MoveCode(),
		Backup: backups, Update: s.updateStatus(), ChecksDevices: s.checksDevices(),
	}
	if s.options.WatchPairing != nil {
		status.WebOrigin = s.options.WebOrigin()
		status.Connected = s.options.IsConnected()
		if !status.Paired && !status.MovingIn && !request.GetWithoutPairingCode() {
			status.PairingCode = s.options.WatchPairing().PairingCode
		}
	}
	return status, nil
}

func (s service) updateStatus() *controlv1.UpdateStatus {
	if s.options.Updates == nil {
		return &controlv1.UpdateStatus{}
	}
	now := s.options.Updates.Status()
	return &controlv1.UpdateStatus{CanUpdate: true, LatestVersion: now.Latest, State: updateStates[now.State], Problem: now.Problem}
}

var updateStates = map[update.State]controlv1.UpdateState{
	update.BackingUp:  controlv1.UpdateState_UPDATE_STATE_BACKING_UP,
	update.Installing: controlv1.UpdateState_UPDATE_STATE_INSTALLING,
	update.Restarting: controlv1.UpdateState_UPDATE_STATE_RESTARTING,
	update.Failed:     controlv1.UpdateState_UPDATE_STATE_FAILED,
}

// UpdateNow answers an update that couldn't start with a status that says why.
func (s service) UpdateNow(ctx context.Context, _ *controlv1.UpdateNowRequest) (*controlv1.UpdateNowResponse, error) {
	if s.options.Updates == nil {
		return nil, connect.NewError(connect.CodeUnimplemented, errors.New("this server wasn't installed from a release, so it can't update itself"))
	}
	if err := s.options.Updates.Now(ctx); err != nil {
		slog.Warn("updating", "error", err)
	}
	return &controlv1.UpdateNowResponse{Update: s.updateStatus()}, nil
}

func (s service) checksDevices() bool {
	return s.options.ChecksDevices != nil && s.options.ChecksDevices()
}

func (s service) StartOwnerRecovery(context.Context, *controlv1.StartOwnerRecoveryRequest) (*controlv1.StartOwnerRecoveryResponse, error) {
	if !s.options.IsPaired() {
		return nil, withProblem(errors.New("there's no household here yet"), controlv1.Problem_KIND_NOT_PAIRED)
	}
	if !s.checksDevices() {
		return nil, connect.NewError(connect.CodeFailedPrecondition, errors.New("owners can still connect with any device, so nobody has to be let back in"))
	}
	return &controlv1.StartOwnerRecoveryResponse{Code: s.options.Recovery.Start(), Lasts: durationpb.New(recovery.Lasts)}, nil
}

func (s service) GetOwnerRecovery(context.Context, *controlv1.GetOwnerRecoveryRequest) (*controlv1.GetOwnerRecoveryResponse, error) {
	if s.options.Recovery == nil {
		return &controlv1.GetOwnerRecoveryResponse{}, nil
	}
	code, recovered := s.options.Recovery.Status()
	return &controlv1.GetOwnerRecoveryResponse{Code: code, Recovered: recovered}, nil
}

func (s service) Stop(context.Context, *controlv1.StopRequest) (*controlv1.StopResponse, error) {
	busy := withProblem(errors.New("a backup, a restore or an update is running"), controlv1.Problem_KIND_BUSY)
	updates, backups := s.options.Updates, s.options.Backups
	if updates != nil && !updates.Hold() {
		return nil, busy
	}
	releaseUpdates := func() {
		if updates != nil {
			updates.Release()
		}
	}
	if !backups.Hold() {
		releaseUpdates()
		return nil, busy
	}
	slog.Info("stopping, because a person asked")
	// Both stay held, so that nothing starts in the meantime that stopping would cut off.
	if err := s.options.Stop(); err != nil {
		backups.Release()
		releaseUpdates()
		return nil, err
	}
	return &controlv1.StopResponse{}, nil
}

func (s service) backupStatus(ctx context.Context) (*controlv1.BackupStatus, error) {
	b, err := s.options.Backups.Status(ctx)
	if err != nil {
		return nil, err
	}
	status := &controlv1.BackupStatus{
		Folder: b.Folder, IsStandardFolder: b.IsStandardFolder, OnSameDrive: b.OnSameDrive, TimeZone: b.TimeZone,
		Schedule: &controlv1.BackupSchedule{
			Weekly: b.Schedule.Weekly, Weekday: uint32(b.Schedule.Weekday), Hour: uint32(b.Schedule.Hour),
		},
		LastBackupAt: timestamp(b.LatestAt), LastFileAt: timestamp(b.FileAt), NextBackupAt: timestamp(b.NextAt), Busy: b.Busy,
		RecoveryKeyConfirmed: b.KeyConfirmed,
	}
	for _, span := range b.Clock {
		status.Clock = append(status.Clock, &controlv1.ClockSpan{Since: timestamppb.New(span.Since), UtcOffsetSeconds: int32(span.Offset)})
	}
	if b.Problem != nil {
		status.Problem = &controlv1.Problem{Kind: backup.ProblemOf(b.Problem)}
	}
	return status, nil
}

func timestamp(t time.Time) *timestamppb.Timestamp {
	if t.IsZero() {
		return nil
	}
	return timestamppb.New(t)
}

func (s service) SetBackupFolder(ctx context.Context, request *controlv1.SetBackupFolderRequest) (*controlv1.SetBackupFolderResponse, error) {
	moved, err := s.options.Backups.SetFolder(ctx, request.GetFolder())
	if err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.SetBackupFolderResponse{Backup: status, BackupsMoved: uint32(moved.Count), BackupsLeftIn: moved.LeftIn}, err
}

func (s service) SetBackupSchedule(ctx context.Context, request *controlv1.SetBackupScheduleRequest) (*controlv1.SetBackupScheduleResponse, error) {
	wanted := request.GetSchedule()
	if err := s.options.Backups.SetSchedule(ctx, backup.Schedule{
		Weekly: wanted.GetWeekly(), Weekday: time.Weekday(wanted.GetWeekday()), Hour: int(wanted.GetHour()),
	}); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.SetBackupScheduleResponse{Backup: status}, err
}

func (s service) BackUpNow(ctx context.Context, _ *controlv1.BackUpNowRequest) (*controlv1.BackUpNowResponse, error) {
	isNew, err := s.options.Backups.BackUp(ctx)
	if err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.BackUpNowResponse{Backup: status, Unchanged: !isNew}, err
}

func (s service) GetRecoveryKey(context.Context, *controlv1.GetRecoveryKeyRequest) (*controlv1.GetRecoveryKeyResponse, error) {
	return &controlv1.GetRecoveryKeyResponse{RecoveryKey: s.options.Backups.RecoveryKey()}, nil
}

func (s service) ConfirmRecoveryKey(ctx context.Context, _ *controlv1.ConfirmRecoveryKeyRequest) (*controlv1.ConfirmRecoveryKeyResponse, error) {
	if err := s.options.Backups.ConfirmKey(ctx); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.ConfirmRecoveryKeyResponse{Backup: status}, err
}

func (s service) ListBackups(context.Context, *controlv1.ListBackupsRequest) (*controlv1.ListBackupsResponse, error) {
	backups, err := s.options.Backups.List()
	if err != nil {
		return nil, err
	}
	response := &controlv1.ListBackupsResponse{}
	for _, b := range backups {
		response.Backups = append(response.Backups, &controlv1.Backup{
			Path: b.Path, MadeAt: timestamppb.New(b.MadeAt), SizeBytes: uint64(b.Size),
			BeforeRestore: b.Reason == backup.BeforeRestore, BeforeUpdate: b.Reason == backup.BeforeUpdate,
		})
	}
	return response, nil
}

func (s service) InspectBackup(ctx context.Context, request *controlv1.InspectBackupRequest) (*controlv1.InspectBackupResponse, error) {
	contents, err := s.options.Backups.Inspect(ctx, request.GetPath(), request.GetRecoveryKey())
	if err != nil {
		return nil, err
	}
	return &controlv1.InspectBackupResponse{
		LastChangeAt: timestamp(contents.LastChange), Accounts: uint64(contents.Accounts), Transactions: uint64(contents.Transactions),
		OtherHousehold: contents.WasOtherHousehold, Currency: contents.Currency,
	}, nil
}

func (s service) RestoreBackup(ctx context.Context, request *controlv1.RestoreBackupRequest) (*controlv1.RestoreBackupResponse, error) {
	if err := s.options.Backups.Restore(ctx, request.GetPath(), request.GetRecoveryKey()); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.RestoreBackupResponse{Backup: status}, err
}
