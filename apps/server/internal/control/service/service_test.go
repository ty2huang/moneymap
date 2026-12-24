package service

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"testing"

	"connectrpc.com/connect"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
)

type noRecords struct{ backup.Records }

func (noRecords) Household() (store.Household, bool) { return store.Household{}, false }

func startUnpaired(t *testing.T) (dataDir string, c control.Client) {
	t.Helper()
	dataDir = t.TempDir()
	backups, err := backup.New(t.Context(), dataDir)
	if err != nil {
		t.Fatal(err)
	}
	backups.Use(noRecords{})
	listener, err := control.Listen(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{ConnContext: control.ConnContext, Handler: control.CheckCallers(NewHandler(Options{
		Backups: backups, Version: "test", ComputerName: "PC", WebOrigin: "https://app.example",
		IsPaired:     func() bool { return false },
		IsMovingIn:   func() bool { return false },
		WatchPairing: func() cloud.Status { return cloud.Status{Connected: true, PairingCode: "ABC234"} },
	}))}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return dataDir, newClient(t, dataDir)
}

func newClient(t *testing.T, dataDir string) control.Client {
	t.Helper()
	c, err := control.NewClient(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestThePairingCodeIsShown(t *testing.T) {
	_, c := startUnpaired(t)
	status, err := c.GetStatus(t.Context(), &controlv1.GetStatusRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if status.GetPairingCode() != "ABC234" || status.GetPaired() || status.GetBackup().GetNextBackupAt() != nil {
		t.Errorf("got %v", status)
	}
}

func TestAServerThatCannotUpdateSaysSo(t *testing.T) {
	_, c := startUnpaired(t)
	if _, err := c.UpdateNow(t.Context(), &controlv1.UpdateNowRequest{}); connect.CodeOf(err) != connect.CodeUnimplemented {
		t.Errorf("got %v", err)
	}
}

func TestSettingsAreKept(t *testing.T) {
	_, c := startUnpaired(t)
	folder := t.TempDir()
	if _, err := c.SetBackupFolder(t.Context(), &controlv1.SetBackupFolderRequest{Folder: folder}); err != nil {
		t.Fatal(err)
	}
	response, err := c.SetBackupSchedule(t.Context(), &controlv1.SetBackupScheduleRequest{
		Schedule: &controlv1.BackupSchedule{Weekly: true, Weekday: 6, Hour: 23},
	})
	if err != nil {
		t.Fatal(err)
	}
	b := response.GetBackup()
	if b.GetFolder() != folder || b.GetIsStandardFolder() || !b.GetSchedule().GetWeekly() || b.GetSchedule().GetWeekday() != 6 || b.GetSchedule().GetHour() != 23 {
		t.Errorf("got %v", b)
	}
}

func TestErrorsSayWhatAPersonCanDo(t *testing.T) {
	_, c := startUnpaired(t)
	_, err := c.SetBackupFolder(t.Context(), &controlv1.SetBackupFolderRequest{Folder: filepath.Join(t.TempDir(), "gone")})
	if control.ProblemOf(err) != controlv1.Problem_KIND_FOLDER_MISSING {
		t.Errorf("got %v", err)
	}
	if _, err := c.BackUpNow(t.Context(), &controlv1.BackUpNowRequest{}); control.ProblemOf(err) != controlv1.Problem_KIND_NOT_PAIRED {
		t.Errorf("got %v", err)
	}
	_, err = c.SetBackupSchedule(t.Context(), &controlv1.SetBackupScheduleRequest{Schedule: &controlv1.BackupSchedule{Hour: 24}})
	if connect.CodeOf(err) != connect.CodeInvalidArgument {
		t.Errorf("got %v", err)
	}
}

func TestOneServerForEachDataFolder(t *testing.T) {
	dataDir, c := startUnpaired(t)
	if _, err := control.Listen(dataDir); err == nil {
		t.Error("a second server started")
	}
	if _, err := c.GetStatus(t.Context(), &controlv1.GetStatusRequest{}); err != nil {
		t.Errorf("the first stopped working: %v", err)
	}
}

func TestNoServer(t *testing.T) {
	dataDir := t.TempDir()
	if _, err := newClient(t, dataDir).GetStatus(t.Context(), &controlv1.GetStatusRequest{}); !errors.Is(err, control.ErrNotRunning) {
		t.Errorf("got %v", err)
	}
	listener, err := control.Listen(dataDir)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := newClient(t, dataDir).GetStatus(ctx, &controlv1.GetStatusRequest{}); errors.Is(err, control.ErrNotRunning) {
		t.Errorf("got %v", err)
	}
	if err := listener.Close(); err != nil {
		t.Fatal(err)
	}
}
