package service

import (
	"context"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"connectrpc.com/connect"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	"github.com/ty2huang/moneymap/apps/server/internal/control"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	controlv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/control/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type noRecords struct{ backup.Records }

func (noRecords) Household() (store.Household, bool) { return store.Household{}, false }

func startUnpaired(t *testing.T) (dataDir string, c control.Client) {
	t.Helper()
	dataDir, _, c = start(t, false, false, func() error { return errors.New("this test's server can't stop") })
	return dataDir, c
}

func startStoppable(t *testing.T, stop func() error) (dataDir string, backups *backup.Backups, c control.Client) {
	t.Helper()
	return start(t, false, false, stop)
}

func start(t *testing.T, isPaired, checksDevices bool, stop func() error) (dataDir string, backups *backup.Backups, c control.Client) {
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
		Backups: backups, Recovery: &recovery.Recovery{}, ChecksDevices: func() bool { return checksDevices }, Version: "test", ComputerName: "PC",
		IsPaired:     func() bool { return isPaired },
		IsMovingIn:   func() bool { return false },
		MoveCode:     func() string { return "" },
		WebOrigin:    func() string { return "https://app.example" },
		WatchPairing: func() cloud.Status { return cloud.Status{Connected: true, PairingCode: "ABC234"} },
		IsConnected:  func() bool { return true },
		Stop:         stop,
	}))}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() { _ = server.Close() })
	return dataDir, backups, newClient(t, dataDir)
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

func TestNoPairingCodeForProgramsThatShowNone(t *testing.T) {
	_, c := startUnpaired(t)
	status, err := c.GetStatus(t.Context(), &controlv1.GetStatusRequest{WithoutPairingCode: true})
	if err != nil {
		t.Fatal(err)
	}
	if status.GetPairingCode() != "" || !status.GetConnected() {
		t.Errorf("got %v", status)
	}
}

func TestTheCodeThatLetsAnOwnerBackInIsShown(t *testing.T) {
	_, unpaired := startUnpaired(t)
	if _, err := unpaired.StartOwnerRecovery(t.Context(), &controlv1.StartOwnerRecoveryRequest{}); control.ProblemOf(err) != controlv1.Problem_KIND_NOT_PAIRED {
		t.Errorf("got %v without a household", err)
	}
	stop := func() error { return nil }
	_, _, unchecked := start(t, true, false, stop)
	if _, err := unchecked.StartOwnerRecovery(t.Context(), &controlv1.StartOwnerRecoveryRequest{}); connect.CodeOf(err) != connect.CodeFailedPrecondition {
		t.Errorf("got %v although any device can connect", err)
	}
	_, _, c := start(t, true, true, stop)
	if status, err := c.GetStatus(t.Context(), &controlv1.GetStatusRequest{}); err != nil || !status.GetChecksDevices() {
		t.Errorf("got %v, %v", status, err)
	}
	started, err := c.StartOwnerRecovery(t.Context(), &controlv1.StartOwnerRecoveryRequest{})
	if err != nil {
		t.Fatal(err)
	}
	now, err := c.GetOwnerRecovery(t.Context(), &controlv1.GetOwnerRecoveryRequest{})
	if err != nil {
		t.Fatal(err)
	}
	if len(started.GetCode()) != 6 || now.GetCode() != started.GetCode() || now.GetRecovered() != "" {
		t.Errorf("got %v, then %v", started, now)
	}
}

// slowRecords make a backup wait until the test lets it go on.
type slowRecords struct {
	noRecords
	asked, goOn chan struct{}
}

func (r slowRecords) Household() (store.Household, bool) {
	select {
	case r.asked <- struct{}{}:
		<-r.goOn
	default:
	}
	return store.Household{}, false
}

func TestStoppingWaitsForBackups(t *testing.T) {
	stopped := make(chan struct{}, 1)
	_, backups, c := startStoppable(t, func() error {
		stopped <- struct{}{}
		return nil
	})
	records := slowRecords{asked: make(chan struct{}, 1), goOn: make(chan struct{})}
	backups.Use(records)
	done := make(chan struct{})
	go func() {
		defer close(done)
		_, _ = backups.BackUp(t.Context())
	}()
	<-records.asked
	if _, err := c.Stop(t.Context(), &controlv1.StopRequest{}); control.ProblemOf(err) != controlv1.Problem_KIND_BUSY || len(stopped) > 0 {
		t.Errorf("during a backup: got %v", err)
	}
	close(records.goOn)
	<-done
	if _, err := c.Stop(t.Context(), &controlv1.StopRequest{}); err != nil || len(stopped) != 1 {
		t.Errorf("got %v", err)
	}
	if backups.Hold() {
		t.Error("a backup could start while the server stops")
	}
}

func TestBackupsGoOnIfTheServerCannotStop(t *testing.T) {
	_, backups, c := startStoppable(t, func() error { return errors.New("no access") })
	if _, err := c.Stop(t.Context(), &controlv1.StopRequest{}); connect.CodeOf(err) != connect.CodeInternal {
		t.Errorf("got %v", err)
	}
	if !backups.Hold() {
		t.Error("no backup can start anymore")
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

type ownRecords struct {
	noRecords
	*store.Store
	household store.Household
}

func (r ownRecords) Household() (store.Household, bool) { return r.household, true }

func openRecords(t *testing.T, household store.Household) ownRecords {
	t.Helper()
	records, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), household)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = records.Close() })
	return ownRecords{Store: records, household: household}
}

func TestABackupSaysThatItsFromAnotherHousehold(t *testing.T) {
	_, backups, c := startStoppable(t, func() error { return nil })
	deleted := openRecords(t, store.Household{ID: "deleted", Currency: "USD", TimeZone: "America/Toronto"})
	owner := member.Member{UserID: "jordan", HouseholdID: "deleted", Role: homev1.Role_ROLE_OWNER}
	if _, err := deleted.AddSample(t.Context(), owner); err != nil {
		t.Fatal(err)
	}
	backups.Use(deleted)
	if _, err := backups.BackUp(t.Context()); err != nil {
		t.Fatal(err)
	}
	made, err := c.ListBackups(t.Context(), &controlv1.ListBackupsRequest{})
	if err != nil {
		t.Fatal(err)
	}
	request := &controlv1.InspectBackupRequest{Path: made.GetBackups()[0].GetPath(), RecoveryKey: backups.RecoveryKey()}
	for id, isOther := range map[string]bool{"deleted": false, "new": true} {
		backups.Use(openRecords(t, store.Household{ID: id, Currency: "CAD", TimeZone: "America/Toronto"}))
		found, err := c.InspectBackup(t.Context(), request)
		if err != nil || found.GetOtherHousehold() != isOther || found.GetCurrency() != "USD" {
			t.Errorf("%s: got %v, %v", id, found, err)
		}
	}
}

func TestBackupsSayWhyTheyWereMadeAndHowManyMoved(t *testing.T) {
	_, backups, c := startStoppable(t, func() error { return nil })
	records := openRecords(t, store.Household{ID: "home", Currency: "CAD", TimeZone: "America/Toronto"})
	backups.Use(records)
	owner := member.Member{UserID: "jordan", HouseholdID: "home", Role: homev1.Role_ROLE_OWNER}
	if _, err := records.AddSample(t.Context(), owner); err != nil {
		t.Fatal(err)
	}
	if err := backups.BackUpBeforeUpdate(t.Context()); err != nil {
		t.Fatal(err)
	}
	list := func() []*controlv1.Backup {
		t.Helper()
		made, err := c.ListBackups(t.Context(), &controlv1.ListBackupsRequest{})
		if err != nil {
			t.Fatal(err)
		}
		return made.GetBackups()
	}
	made := list()
	if len(made) != 1 || !made[0].GetBeforeUpdate() || made[0].GetBeforeRestore() {
		t.Fatalf("before an update: got %v", made)
	}
	moved, err := c.SetBackupFolder(t.Context(), &controlv1.SetBackupFolderRequest{Folder: t.TempDir()})
	if err != nil || moved.GetBackupsMoved() != 1 || moved.GetBackupsLeftIn() != "" {
		t.Fatalf("got %v, %v", moved, err)
	}
	path := list()[0].GetPath()
	if err := os.Rename(path, strings.Replace(path, "before-update", "before-restore", 1)); err != nil {
		t.Fatal(err)
	}
	if made := list(); len(made) != 1 || !made[0].GetBeforeRestore() || made[0].GetBeforeUpdate() {
		t.Errorf("before a restore: got %v", made)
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
