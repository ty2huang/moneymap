package home

import (
	"errors"
	"os"
	"testing"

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
	assign(t, m.to, m.movedIn(oneMove))
	if !m.to.IsPaired() || m.to.isSaved.Load() {
		t.Fatal("the installed database must open with the assignment still due for sync")
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	assign(t, m.to, m.movedIn(oneMove))
	if !m.to.isSaved.Load() {
		t.Fatal("the assignment was not retried")
	}
	if names := namesOn(t, m.to, m.toURL, m.key); len(names) != 1 || names[0] != "Moved" {
		t.Fatalf("got %v after retrying", names)
	}
}
