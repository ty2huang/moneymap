package home

import (
	"context"
	"errors"
	"os"
	"testing"
	"time"

	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
)

func TestMoveNeedsDirectorySyncBeforeReleaseAndOpensAfterConfirmation(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("needs an account that file permissions apply to")
	}
	dir := t.TempDir()
	m := startMove(t, dir)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	if err := os.Chmod(dir, 0o300); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = os.Chmod(dir, 0o700) }()
	progress, err := m.to.copyRecords(t.Context(), m.cloud, m.movingIn(oneMove))
	if progress != cloudv1.MoveProgress_MOVE_PROGRESS_FAILED || !errors.Is(err, os.ErrPermission) {
		t.Fatalf("reported %v with an unsynced database: %v", progress, err)
	}
	assign(t, m.to, m.movedIn(oneMove))
	updated := m.movedIn(oneMove)
	updated.Tunnel = &cloudv1.Tunnel{Hostname: "moved.example"}
	assign(t, m.to, updated)
	if !m.to.IsPaired() || m.to.isSaved.Load() {
		t.Fatal("the installed database must open with the assignment still due for sync")
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	stopped := make(chan error, 1)
	go func() { stopped <- m.to.RunMoves(ctx, m.cloud) }()
	defer func() {
		cancel()
		if err := <-stopped; err != nil {
			t.Error(err)
		}
	}()
	for deadline := time.Now().Add(5 * time.Second); !m.to.isSaved.Load(); time.Sleep(time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the assignment was not synced locally")
		}
	}
	if names := namesOn(t, m.to, m.toURL, m.key); len(names) != 1 || names[0] != "Moved" {
		t.Fatalf("got %v after retrying", names)
	}
}
