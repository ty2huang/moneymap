package home

import (
	"context"
	"crypto/ed25519"
	"net/http/httptest"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func TestAnOwnerRestoresABackupFromAnApp(t *testing.T) {
	public, private, _ := ed25519.GenerateKey(nil)
	h, backups := openWithBackups(t, t.TempDir())
	server := httptest.NewServer(h)
	defer server.Close()
	assign(t, h, assignment(public, oneHousehold))
	ctx, stop := context.WithCancel(t.Context())
	ended := make(chan error, 1)
	go func() { ended <- backups.Run(ctx) }()
	defer func() {
		stop()
		if err := <-ended; err != nil {
			t.Error(err)
		}
	}()

	conn, _ := signInTo(t, h, server.URL, private, oneHousehold)
	status := func() *homev1.BackupTask {
		t.Helper()
		return ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_GetServerStatus{}}).GetServerStatus().GetBackupTask()
	}
	finish := func(id string) {
		t.Helper()
		for deadline := time.Now().Add(10 * time.Second); status().GetState() == homev1.BackupTask_STATE_RUNNING; time.Sleep(5 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatal("still running")
			}
		}
		if task := status(); task.GetId() != id || task.GetState() != homev1.BackupTask_STATE_DONE {
			t.Fatalf("got %v", task)
		}
	}

	addAccount(t, conn, "Backed up")
	backup := uuid.NewString()
	ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_StartBackup{StartBackup: &homev1.StartBackupRequest{TaskId: backup}}})
	finish(backup)
	addAccount(t, conn, "Added later")
	made := ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_ListBackups{}}).GetBackups().GetBackups()
	if len(made) == 0 {
		t.Fatal("no backups")
	}

	other, _ := signInTo(t, h, server.URL, private, oneHousehold)
	restore := uuid.NewString()
	answer := ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_StartRestore{StartRestore: &homev1.StartRestoreRequest{
		TaskId: restore, BackupId: made[len(made)-1].GetId(),
	}}})
	if answer.GetServerStatus().GetBackupTask().GetId() != restore {
		t.Fatalf("got %v", answer)
	}
	// The restore waits 5 seconds for an app that doesn't read that it was disconnected.
	for _, app := range []channel.Conn{conn, other} {
		if _, err := app.Read(t.Context()); err == nil {
			t.Error("an app is still connected")
		}
	}
	for deadline := time.Now().Add(10 * time.Second); backups.LatestTask(oneHousehold) == nil || !backups.LatestTask(oneHousehold).IsDone; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("still restoring")
		}
	}
	conn, _ = signInTo(t, h, server.URL, private, oneHousehold)
	finish(restore)
	if names := accountNames(t, conn); !slices.Equal(names, []string{"Backed up"}) {
		t.Errorf("got accounts %v", names)
	}
	made = ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_ListBackups{}}).GetBackups().GetBackups()
	if len(made) != 2 || !made[0].GetBeforeRestore() || made[0].GetBeforeUpdate() || made[1].GetBeforeRestore() {
		t.Errorf("got %v", made)
	}
}
