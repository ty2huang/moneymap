// Package control lets the command line and the desktop app on this computer see and change how the server runs. What
// each call does is in the contract, in control.proto.
package control

import (
	"context"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"time"

	"connectrpc.com/connect"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
	"github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1/controlv1connect"
)

type Options struct {
	Backups      *backup.Backups
	Version      string
	ComputerName string
	WebOrigin    string
	IsPaired     func() bool
	// WatchPairing is nil in local mode, which has no cloud.
	WatchPairing func() cloud.Status
}

// Listen opens the channel that Dial finds. It fails if another server is using the same data folder.
func Listen(dataDir string) (net.Listener, error) {
	address, err := addressFor(dataDir)
	if err != nil {
		return nil, err
	}
	return listen(address)
}

type connKey struct{}

// Handler and ConnContext go together in the http.Server that serves what Listen returned.
func Handler(o Options) http.Handler {
	mux := http.NewServeMux()
	mux.Handle(controlv1connect.NewControlServiceHandler(service{o}, connect.WithInterceptors(connect.UnaryInterceptorFunc(explain))))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := checkCaller(r.Context().Value(connKey{}).(net.Conn)); err != nil {
			slog.Warn("refused a program on this computer", "error", err)
			_ = connect.NewErrorWriter().Write(w, r, connect.NewError(connect.CodePermissionDenied, errors.New(whoMayCall)))
			return
		}
		mux.ServeHTTP(w, r)
	})
}

func ConnContext(ctx context.Context, conn net.Conn) context.Context {
	return context.WithValue(ctx, connKey{}, conn)
}

// explain turns the errors that a person can do something about into ones that say which they are.
func explain(next connect.UnaryFunc) connect.UnaryFunc {
	return func(ctx context.Context, request connect.AnyRequest) (connect.AnyResponse, error) {
		response, err := next(ctx, request)
		if err == nil || ctx.Err() != nil {
			return response, err
		}
		if errors.Is(err, backup.ErrBadSchedule) {
			return nil, connect.NewError(connect.CodeInvalidArgument, err)
		}
		kind := backup.ProblemOf(err)
		if kind == controlv1.Problem_KIND_UNSPECIFIED {
			slog.Error("answering a program on this computer", "error", err)
			return nil, connect.NewError(connect.CodeInternal, err)
		}
		explained := connect.NewError(connect.CodeFailedPrecondition, err)
		detail, detailErr := connect.NewErrorDetail(&controlv1.Problem{Kind: kind})
		if detailErr != nil {
			return nil, detailErr
		}
		explained.AddDetail(detail)
		return nil, explained
	}
}

type service struct{ options Options }

func (s service) GetStatus(ctx context.Context, _ *controlv1.GetStatusRequest) (*controlv1.GetStatusResponse, error) {
	backups, err := s.backupStatus(ctx)
	if err != nil {
		return nil, err
	}
	status := &controlv1.GetStatusResponse{
		Version: s.options.Version, ComputerName: s.options.ComputerName, WebOrigin: s.options.WebOrigin,
		Paired: s.options.IsPaired(), Backup: backups,
	}
	if s.options.WatchPairing != nil {
		link := s.options.WatchPairing()
		status.Connected = link.Connected
		if !status.Paired {
			status.PairingCode = link.PairingCode
		}
	}
	return status, nil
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
		LastBackupAt: timestamp(b.LatestAt), NextBackupAt: timestamp(b.NextAt), Busy: b.Busy,
		RecoveryKeyConfirmed: b.KeyConfirmed,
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
	if err := s.options.Backups.SetFolder(ctx, request.GetFolder()); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.SetBackupFolderResponse{Backup: status}, err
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
	if err := s.options.Backups.BackUp(ctx); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.BackUpNowResponse{Backup: status}, err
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
	}, nil
}

func (s service) RestoreBackup(ctx context.Context, request *controlv1.RestoreBackupRequest) (*controlv1.RestoreBackupResponse, error) {
	if err := s.options.Backups.Restore(ctx, request.GetPath(), request.GetRecoveryKey()); err != nil {
		return nil, err
	}
	status, err := s.backupStatus(ctx)
	return &controlv1.RestoreBackupResponse{Backup: status}, err
}
