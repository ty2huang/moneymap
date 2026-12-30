package home

import (
	"context"
	"crypto/ed25519"
	"database/sql"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/cloud"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	oneMove     = "5d0c1c8e-6a57-4b9b-8f0e-0a3b5a3c7d21"
	anotherMove = "6e1d2d9f-7b68-4cac-9f1f-1b4c6b4d8e32"
)

// moveCloud answers for the cloud while a household moves.
type moveCloud struct {
	cloud.Identity
	source  *cloudv1.MoveSource
	reports chan cloudv1.MoveProgress
}

func (c moveCloud) MoveSource(context.Context, string) (*cloudv1.MoveSource, error) {
	return c.source, nil
}
func (c moveCloud) ReportMove(_ context.Context, _ string, progress cloudv1.MoveProgress) error {
	c.reports <- progress
	return nil
}

type move struct {
	from, to       *Home
	fromURL, toURL string
	key            ed25519.PrivateKey
	public         ed25519.PublicKey
	cloud          moveCloud
	conn           channel.Conn // of an app at the old server
}

func newIdentity(t *testing.T) cloud.Identity {
	t.Helper()
	identity, err := cloud.LoadIdentity(filepath.Join(t.TempDir(), "key.pem"))
	if err != nil {
		t.Fatal(err)
	}
	return identity
}

func moveToken(t *testing.T, key ed25519.PrivateKey, newServerID, moveID, use string) string {
	t.Helper()
	token, err := jwt.NewWithClaims(jwt.SigningMethodEdDSA, jwt.MapClaims{
		"sub": newServerID, "hid": oneHousehold, "mid": moveID, "aud": "server", "use": use,
		"iat": time.Now().Unix(), "exp": time.Now().Add(time.Minute).Unix(),
	}).SignedString(key)
	if err != nil {
		t.Fatal(err)
	}
	return token
}

// startMove has a household with one account on the old server, and tells both servers that it moves.
func startMove(t *testing.T, newDir string) *move {
	t.Helper()
	m := prepareMove(t, newDir)
	m.start(t)
	return m
}

func prepareMove(t *testing.T, newDir string) *move {
	t.Helper()
	public, private, _ := ed25519.GenerateKey(nil)
	m := &move{from: open(t, t.TempDir()), to: open(t, newDir), key: private, public: public}
	for home, url := range map[*Home]*string{m.from: &m.fromURL, m.to: &m.toURL} {
		server := httptest.NewServer(home)
		t.Cleanup(server.Close)
		*url = server.URL
	}
	assign(t, m.from, assignment(public, oneHousehold))
	m.conn, _ = signInTo(t, m.from, m.fromURL, private, oneHousehold)
	addAccount(t, m.conn, "Moved")
	return m
}

func (m *move) start(t *testing.T) {
	t.Helper()
	leaving := assignment(m.public, oneHousehold)
	leaving.MovingOut = &cloudv1.MovingOut{MoveId: oneMove}
	disconnected := make(chan error)
	go func() {
		_, err := m.conn.Read(t.Context())
		disconnected <- err
	}()
	assign(t, m.from, leaving)
	if <-disconnected == nil {
		t.Error("the app got an answer instead of being disconnected")
	}
	identity := newIdentity(t)
	m.cloud = moveCloud{
		Identity: identity,
		source: &cloudv1.MoveSource{
			Url: m.fromURL, ChannelKey: m.from.options.ChannelKey.Public(), Token: moveToken(t, m.key, identity.ID(), oneMove, "move"),
		},
		reports: make(chan cloudv1.MoveProgress, 1),
	}
	assign(t, m.to, m.movingIn(oneMove))
}

func (m *move) movingIn(id string) *cloudv1.Assignment {
	household := assignment(m.public, oneHousehold).GetHousehold()
	return &cloudv1.Assignment{TokenKeys: [][]byte{m.public}, MovingIn: household, MoveId: id}
}

func (m *move) movedIn(id string) *cloudv1.Assignment {
	moved := assignment(m.public, oneHousehold)
	moved.MoveId = id
	return moved
}

func (m *move) run(t *testing.T) cloudv1.MoveProgress {
	t.Helper()
	// An earlier run can have left one.
	m.cloud.reports = make(chan cloudv1.MoveProgress, 1)
	ctx, stop := context.WithCancel(t.Context())
	stopped := make(chan error, 1)
	go func() { stopped <- m.to.RunMoves(ctx, m.cloud) }()
	defer func() {
		stop()
		if err := <-stopped; err != nil {
			t.Error(err)
		}
	}()
	select {
	case progress := <-m.cloud.reports:
		return progress
	case <-time.After(20 * time.Second):
		t.Fatal("nothing reported")
		return 0
	}
}

func namesOn(t *testing.T, h *Home, url string, key ed25519.PrivateKey) []string {
	t.Helper()
	conn, _ := signInTo(t, h, url, key, oneHousehold)
	return accountNames(t, conn)
}

func arrivals(t *testing.T, h *Home) []string {
	t.Helper()
	files, err := filepath.Glob(filepath.Join(h.options.Dir, "*.arriving*"))
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func TestMovingAHousehold(t *testing.T) {
	t.Parallel()
	newDir := t.TempDir()
	// The household was here before, so there are old records.
	before := open(t, newDir)
	old := httptest.NewServer(before)
	defer old.Close()
	oldPublic, oldPrivate, _ := ed25519.GenerateKey(nil)
	assign(t, before, assignment(oldPublic, oneHousehold))
	conn, _ := signInTo(t, before, old.URL, oldPrivate, oneHousehold)
	addAccount(t, conn, "From last time")
	if _, err := before.options.Backups.BackUp(t.Context()); err != nil {
		t.Fatal(err)
	}
	previous, err := before.options.Backups.List()
	if err != nil || len(previous) != 1 {
		t.Fatal(previous, err)
	}
	assign(t, before, &cloudv1.Assignment{})
	if err := before.Close(); err != nil {
		t.Fatal(err)
	}

	m := startMove(t, newDir)
	if m.to.IsPaired() || !m.to.IsMovingIn() {
		t.Error("the new server doesn't know about the move, or serves the household already")
	}
	if _, answer := signInTo(t, m.from, m.fromURL, m.key, oneHousehold); answer.GetRefused().GetReason() != homev1.Refused_REASON_BUSY {
		t.Errorf("the old server answered %v", answer)
	}
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	if left, _ := filepath.Glob(filepath.Join(m.from.options.Dir, "*.leaving*")); len(left) > 0 {
		t.Errorf("the old server still has %v", left)
	}

	assign(t, m.to, m.movedIn(oneMove))
	if names := namesOn(t, m.to, m.toURL, m.key); !slices.Equal(names, []string{"Moved"}) {
		t.Errorf("got accounts %v", names)
	}
	if left := arrivals(t, m.to); len(left) > 0 {
		t.Errorf("still has %v", left)
	}
	if _, err := os.Stat(filepath.Join(newDir, "household-"+oneHousehold+".db.before-move")); err != nil {
		t.Errorf("the records from last time are gone: %v", err)
	}
	if _, err := m.to.options.Backups.Inspect(t.Context(), previous[0].Path, ""); err != nil {
		t.Errorf("the previous backup no longer opens: %v", err)
	}
}

func TestMoveStartsWithOneLocalBackup(t *testing.T) {
	t.Parallel()
	ctx := t.Context()
	m := prepareMove(t, t.TempDir())
	from, to := m.from.options.Backups, m.to.options.Backups
	if _, err := from.BackUp(ctx); err != nil {
		t.Fatal(err)
	}
	old, err := from.List()
	if err != nil || len(old) != 1 {
		t.Fatal(old, err)
	}
	key := to.RecoveryKey()
	m.start(t)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	assign(t, m.to, m.movedIn(oneMove))
	files, err := to.List()
	if err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	status, err := to.Status(ctx)
	if err != nil || !status.FileAt.Equal(files[0].MadeAt) || status.KeyConfirmed || to.RecoveryKey() != key {
		t.Fatal(status, err)
	}
	if contents, err := to.Inspect(ctx, files[0].Path, ""); err != nil || contents.Accounts != 1 {
		t.Fatal(contents, err)
	}
	if _, err := from.Inspect(ctx, files[0].Path, ""); backup.ProblemOf(err) != backup.WrongKey {
		t.Errorf("old computer opening the new backup: %v", err)
	}
	if _, err := to.Inspect(ctx, old[0].Path, ""); backup.ProblemOf(err) != backup.WrongKey {
		t.Errorf("new computer opening the old backup: %v", err)
	}
	if _, err := to.Inspect(ctx, old[0].Path, from.RecoveryKey()); err != nil {
		t.Fatal(err)
	}
	if err := m.to.Close(); err != nil {
		t.Fatal(err)
	}
	_, reopened := openWithBackups(t, m.to.options.Dir)
	if made, err := reopened.BackUp(ctx); err != nil || made {
		t.Errorf("made another backup after restarting: %v, %v", made, err)
	}
}

func TestABusyBackupDoesNotBlockTheMove(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	b := m.to.options.Backups
	if !b.Hold() {
		t.Fatal("already busy")
	}
	assign(t, m.to, m.movedIn(oneMove))
	b.Release()
	if status, err := b.Status(t.Context()); err != nil || !errors.Is(status.Problem, backup.ErrBusy) {
		t.Fatal(status, err)
	}
	waitForMoveBackup(t, b)
}

func TestRestartAfterCommitBeforeInstallation(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	m := startMove(t, dir)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatal(progress)
	}
	arrival, err := m.to.arrivalPath(oneHousehold, oneMove)
	if err != nil {
		t.Fatal(err)
	}
	ctx := t.Context()
	if err := m.to.options.Backups.CommitArrival(ctx, oneHousehold, oneMove, arrival, arrival+".backup"); err != nil {
		t.Fatal(err)
	}
	if err := m.to.Close(); err != nil {
		t.Fatal(err)
	}
	again, b := openWithBackups(t, dir)
	if progress, err := again.copyRecords(ctx, m.cloud, m.movingIn(oneMove)); err != nil || progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatal(progress, err)
	}
	if left := arrivals(t, again); len(left) != 1 || left[0] != arrival {
		t.Fatalf("recreated a committed stage: %v", left)
	}
	assign(t, again, m.movedIn(oneMove))
	if files, err := b.List(); err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	if status, err := b.Status(ctx); err != nil || status.Problem != nil {
		t.Fatalf("another backup still queued: %+v, %v", status, err)
	}
}

func TestBlockedMoveBackupAfterRestart(t *testing.T) {
	for _, proof := range []string{"marker", "assignment"} {
		t.Run(proof, func(t *testing.T) {
			t.Parallel()
			checkConfirmedBackup(t, proof)
		})
	}
}

func checkConfirmedBackup(t *testing.T, proof string) {
	t.Helper()
	dir := t.TempDir()
	m := startMove(t, dir)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	pending := filepath.Join(dir, "pending-backups")
	if err := os.Remove(pending); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(pending, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	b := m.to.options.Backups
	if !b.Hold() {
		t.Fatal("already busy")
	}
	assign(t, m.to, m.movedIn(oneMove))
	b.Release()
	t.Run("edit", func(t *testing.T) {
		conn, _ := signInTo(t, m.to, m.toURL, m.key, oneHousehold)
		addAccount(t, conn, "After the move")
	})
	if proof == "marker" {
		assign(t, m.to, assignment(m.public, oneHousehold))
	} else {
		arrival, err := m.to.arrivalPath(oneHousehold, oneMove)
		if err != nil {
			t.Fatal(err)
		}
		if err := os.Remove(filepath.Join(arrival+".backup", "confirmed")); err != nil {
			t.Fatal(err)
		}
	}
	if err := m.to.Close(); err != nil {
		t.Fatal(err)
	}
	local := filepath.Join(dir, "backups")
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(local, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	again, reopened := openWithBackups(t, dir)
	if status, err := reopened.Status(t.Context()); err != nil || status.Problem == nil {
		t.Fatalf("pending backup missing after restart: %+v, %v", status, err)
	}
	if err := os.Remove(local); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(pending); err != nil {
		t.Fatal(err)
	}
	waitForMoveBackup(t, reopened)
	files, err := reopened.List()
	if err != nil || len(files) != 1 {
		t.Fatal(files, err)
	}
	if contents, err := reopened.Inspect(t.Context(), files[0].Path, ""); err != nil || contents.Accounts != 1 {
		t.Fatalf("expected just the transferred account: %+v, %v", contents, err)
	}
	if left := arrivals(t, again); len(left) != 0 {
		t.Errorf("left behind %v", left)
	}
}

func TestAnUpgradeThatCannotStageTheBackupStillOpensTheHousehold(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	arrival, err := m.to.arrivalPath(oneHousehold, oneMove)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(arrival + ".backup"); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(arrival+".backup", 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(arrival+".backup", "backup.json"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	assign(t, m.to, m.movedIn(oneMove))
	if names := namesOn(t, m.to, m.toURL, m.key); !slices.Equal(names, []string{"Moved"}) {
		t.Fatalf("got accounts %v", names)
	}
	b := m.to.options.Backups
	if status, err := b.Status(t.Context()); err != nil || status.Problem == nil {
		t.Fatalf("missing backup failure: %+v, %v", status, err)
	}
	waitForMoveBackup(t, b)
}

func waitForMoveBackup(t *testing.T, b *backup.Backups) {
	t.Helper()
	ctx, cancel := context.WithCancel(t.Context())
	stopped := make(chan error, 1)
	go func() { stopped <- b.Run(ctx) }()
	defer func() {
		cancel()
		if err := <-stopped; err != nil {
			t.Error(err)
		}
	}()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(10 * time.Millisecond) {
		status, err := b.Status(ctx)
		if err == nil && !status.FileAt.IsZero() && status.Problem == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("no retry after the move: %v, %v", status, err)
		}
	}
}

func TestAnInterruptedStageIsRebuiltOnUpgrade(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	arrival, err := m.to.arrivalPath(oneHousehold, oneMove)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(arrival+".backup", "backup.json")); err != nil {
		t.Fatal(err)
	}
	again, b := openWithBackups(t, m.to.options.Dir)
	assign(t, again, m.movedIn(oneMove))
	if files, err := b.List(); err != nil || len(files) != 1 {
		t.Fatalf("got %v, %v", files, err)
	}
}

func TestCancellingLeavesUnrelatedDirectoriesAlone(t *testing.T) {
	h := open(t, t.TempDir())
	dir := filepath.Join(h.options.Dir, "household-old.db.arriving-notes.backup")
	if err := os.MkdirAll(filepath.Join(dir, "keep"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := h.removeArrivals(t.Context(), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(dir, "keep")); err != nil {
		t.Fatal(err)
	}
}

func TestACancelledMove(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Fatalf("got %v", progress)
	}
	if len(arrivals(t, m.to)) != 2 {
		t.Errorf("got %v", arrivals(t, m.to))
	}
	assign(t, m.to, &cloudv1.Assignment{TokenKeys: [][]byte{m.public}})
	if files, _, err := m.to.options.Backups.ListFor(t.Context(), oneHousehold); err != nil || len(files) != 0 {
		t.Errorf("backups after cancellation: %v, %v", files, err)
	}
	if left := arrivals(t, m.to); len(left) > 0 {
		t.Errorf("the new server still has %v", left)
	}
	assign(t, m.from, assignment(m.public, oneHousehold))
	if names := namesOn(t, m.from, m.fromURL, m.key); !slices.Equal(names, []string{"Moved"}) {
		t.Errorf("got accounts %v", names)
	}
}

// The server may not have heard that the first move was cancelled.
func TestRecordsFromAnEarlierMoveArentUsed(t *testing.T) {
	t.Parallel()
	for name, next := range map[string]func(*move) *cloudv1.Assignment{
		"while the next one copies": func(m *move) *cloudv1.Assignment { return m.movingIn(anotherMove) },
		"once the next one is done": func(m *move) *cloudv1.Assignment { return m.movedIn(anotherMove) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			m := startMove(t, t.TempDir())
			if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
				t.Fatalf("got %v", progress)
			}
			again := open(t, m.to.options.Dir)
			if len(arrivals(t, again)) != 2 {
				t.Errorf("got %v after a restart", arrivals(t, again))
			}
			assign(t, again, next(m))
			if left := arrivals(t, again); len(left) > 0 {
				t.Errorf("still has %v", left)
			}
		})
	}
}

func TestRecordsCantBeCopiedUntilTheMoveIsSaved(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	assign(t, m.from, assignment(m.public, oneHousehold))
	saved := m.from.path()
	if err := os.Remove(saved); err != nil {
		t.Fatal(err)
	}
	// A folder that isn't empty can't be replaced with a file.
	if err := os.MkdirAll(filepath.Join(saved, "in the way"), 0o700); err != nil {
		t.Fatal(err)
	}
	leaving := assignment(m.public, oneHousehold)
	leaving.MovingOut = &cloudv1.MovingOut{MoveId: oneMove}
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if err := m.from.Assign(ctx, leaving); err == nil {
		t.Fatal("saved the assignment over a folder")
	}
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE {
		t.Errorf("got %v", progress)
	}
	if err := os.RemoveAll(saved); err != nil {
		t.Fatal(err)
	}
	assign(t, m.from, leaving)
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Errorf("got %v", progress)
	}
}

func TestOnlyTheNewServerCanCopyTheRecords(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]func(*testing.T, *move){
		"another token": func(t *testing.T, m *move) {
			m.cloud.source.Token = moveToken(t, m.key, m.cloud.ID(), oneMove, "something else")
		},
		"another computer has the token": func(t *testing.T, m *move) { m.cloud.Identity = newIdentity(t) },
		"the token is for nobody's key": func(t *testing.T, m *move) {
			m.cloud.source.Token = moveToken(t, m.key, "new server", oneMove, "move")
		},
		"another move started meanwhile": func(t *testing.T, m *move) {
			next := assignment(m.public, oneHousehold)
			next.MovingOut = &cloudv1.MovingOut{MoveId: anotherMove}
			assign(t, m.from, next)
		},
		"a member's token": func(t *testing.T, m *move) {
			m.cloud.source.Token = issue(t, m.key, oneHousehold, time.Now())
		},
		"the move is off": func(t *testing.T, m *move) {
			assign(t, m.from, assignment(m.public, oneHousehold))
		},
		"another computer answers": func(t *testing.T, m *move) {
			m.cloud.source.ChannelKey = m.to.options.ChannelKey.Public()
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			m := startMove(t, t.TempDir())
			change(t, m)
			if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE {
				t.Errorf("got %v", progress)
			}
			if left := arrivals(t, m.to); len(left) > 0 {
				t.Errorf("got %v", left)
			}
		})
	}
}

func TestRecordsThatCantBeUsedArentMoved(t *testing.T) {
	t.Parallel()
	for change, want := range map[string]cloudv1.MoveProgress{
		"INSERT INTO goose_db_version (version_id, is_applied) VALUES (99999, 1)":    cloudv1.MoveProgress_MOVE_PROGRESS_RECORDS_TOO_NEW,
		"UPDATE household SET household_id = '7c1d2c1c-3f0b-4d55-8a0a-2f1b8f1e9a22'": cloudv1.MoveProgress_MOVE_PROGRESS_FAILED,
	} {
		t.Run(want.String(), func(t *testing.T) {
			t.Parallel()
			m := startMove(t, t.TempDir())
			db, err := sql.Open("sqlite", filepath.Join(m.from.options.Dir, "household-"+oneHousehold+".db"))
			if err != nil {
				t.Fatal(err)
			}
			if _, err := db.Exec(change); err != nil {
				t.Fatal(err)
			}
			if err := db.Close(); err != nil {
				t.Fatal(err)
			}
			if progress := m.run(t); progress != want {
				t.Errorf("got %v", progress)
			}
		})
	}
}

func TestABackupCantBeRestoredDuringAMove(t *testing.T) {
	t.Parallel()
	m := startMove(t, t.TempDir())
	if err := m.from.Replace(t.Context(), "unused", func() error { return nil }); !errors.Is(err, errMovingOut) {
		t.Errorf("got %v", err)
	}

	assign(t, m.from, assignment(m.public, oneHousehold))
	err := m.from.Replace(t.Context(), "unused", func() error {
		leaving := assignment(m.public, oneHousehold)
		leaving.MovingOut = &cloudv1.MovingOut{MoveId: oneMove}
		assign(t, m.from, leaving)
		return nil
	})
	if !errors.Is(err, errMovingOut) {
		t.Errorf("got %v for a move that began meanwhile", err)
	}
	if progress := m.run(t); progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Errorf("got %v", progress)
	}
}
