package home

import (
	"context"
	"database/sql"
	"errors"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/identity/identitytest"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	notApproved = cloudv1.MoveProgress_MOVE_PROGRESS_NOT_APPROVED
	copyingNow  = cloudv1.MoveProgress_MOVE_PROGRESS_COPYING
)

// approvedMove is of a household whose owner has an app that can approve moves.
type approvedMove struct {
	*move
	phone identitytest.Device
}

func startApprovedMove(t *testing.T) approvedMove {
	t.Helper()
	m := approvedMove{prepareMove(t, t.TempDir()), identitytest.NewDevice(t)}
	conn, answer := greet(t, m.from, m.fromURL, func(conn channel.Conn) *homev1.Hello {
		return &homev1.Hello{
			Protocol: live.Protocol, AccessToken: issue(t, m.key, oneHousehold, time.Now()),
			Device: m.phone.Prove(m.phone.Start(), conn.Binding()),
		}
	})
	if answer.GetWelcome() == nil {
		t.Fatalf("got %v", answer)
	}
	m.conn = conn
	m.start(t)
	return m
}

func (m approvedMove) approve(t *testing.T, code string, change ...func(*homev1.ApproveMoveRequest)) *homev1.ServerMessage {
	t.Helper()
	conn := dialHome(t, m.from, m.fromURL)
	request := &homev1.ApproveMoveRequest{
		AccessToken: issue(t, m.key, oneHousehold, time.Now()), Device: m.phone.Prove(m.phone.Start(), conn.Binding()),
		MoveId: oneMove, Code: code,
	}
	for _, change := range change {
		change(request)
	}
	return ask(t, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_ApproveMove{ApproveMove: request}})
}

// keepMoving has a computer try for as long as the test runs, and gives what it reports.
func keepMoving(t *testing.T, to *Home, cloud moveCloud) (next func() cloudv1.MoveProgress) {
	t.Helper()
	return keepMovingWith(t, to, func(cloud moveCloud) MoveCloud { return cloud }, cloud)
}

func keepMovingWith(
	t *testing.T, to *Home, change func(moveCloud) MoveCloud, cloud moveCloud,
) (next func() cloudv1.MoveProgress) {
	t.Helper()
	cloud.reports = make(chan cloudv1.MoveProgress, 100)
	ctx, stop := context.WithCancel(t.Context())
	stopped := make(chan error, 1)
	go func() { stopped <- to.RunMoves(ctx, change(cloud)) }()
	t.Cleanup(func() {
		stop()
		if err := <-stopped; err != nil {
			t.Error(err)
		}
	})
	return func() cloudv1.MoveProgress {
		t.Helper()
		select {
		case progress := <-cloud.reports:
			return progress
		case <-time.After(20 * time.Second):
			t.Fatal("nothing reported")
			return 0
		}
	}
}

func TestAnOwnerApprovesAMoveWithTheNewComputersCode(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	if code := m.to.MoveCode(); code != "" {
		t.Errorf("shows %q before the old computer wants it", code)
	}
	next := keepMoving(t, m.to, m.cloud)
	if progress := next(); progress != notApproved {
		t.Fatalf("got %v without an approval", progress)
	}
	code := m.to.MoveCode()
	if code == "" {
		t.Fatal("shows no code")
	}
	wrong := "22222" + map[bool]string{true: "3", false: "2"}[code == "222222"]
	if answer := m.approve(t, wrong); answer.GetError().GetCode() != homev1.Error_CODE_INVALID {
		t.Fatalf("got %v for a wrong code", answer)
	}
	if progress := next(); progress != notApproved || m.to.MoveCode() != code || len(arrivals(t, m.to)) > 0 {
		t.Errorf("got %v after a wrong code, and the code %q instead of %q", progress, m.to.MoveCode(), code)
	}
	if answer := m.approve(t, code); answer.GetDone() == nil {
		t.Fatalf("got %v", answer)
	}
	progress := next()
	for progress == notApproved {
		progress = next()
	}
	if progress != copyingNow {
		t.Errorf("got %v once it was approved", progress)
	}
	for progress == copyingNow {
		progress = next()
	}
	if progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Errorf("got %v", progress)
	}
	if code := m.to.MoveCode(); code != "" {
		t.Errorf("still shows %q", code)
	}
	assign(t, m.to, m.movedIn(oneMove))
	conn, _ := greet(t, m.to, m.toURL, func(conn channel.Conn) *homev1.Hello {
		return &homev1.Hello{
			Protocol: live.Protocol - 1, AccessToken: issue(t, m.key, oneHousehold, time.Now()),
			Device: m.phone.Prove(m.phone.Start(), conn.Binding()),
		}
	})
	if names := accountNames(t, conn); !slices.Equal(names, []string{"Moved"}) {
		t.Errorf("got accounts %v", names)
	}
	if !m.to.current().records.MovesNeedApproval() {
		t.Error("the next move wouldn't need an approval")
	}
}

func TestOnlyAnOwnersDeviceApprovesThisMove(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	next := keepMoving(t, m.to, m.cloud)
	next()
	stranger := identitytest.NewDevice(t)
	refused := func(reason homev1.Refused_Reason) func(*homev1.ServerMessage) bool {
		return func(answer *homev1.ServerMessage) bool { return answer.GetRefused().GetReason() == reason }
	}
	failed := func(code homev1.Error_Code) func(*homev1.ServerMessage) bool {
		return func(answer *homev1.ServerMessage) bool { return answer.GetError().GetCode() == code }
	}
	for name, test := range map[string]struct {
		change func(*homev1.ApproveMoveRequest)
		isIt   func(*homev1.ServerMessage) bool
	}{
		"another move": {
			func(r *homev1.ApproveMoveRequest) { r.MoveId = anotherMove }, failed(homev1.Error_CODE_NOT_FOUND),
		},
		"a token that the cloud didn't sign": {
			func(r *homev1.ApproveMoveRequest) { r.AccessToken = "made up" }, refused(homev1.Refused_REASON_BAD_TOKEN),
		},
		"an editor": {
			func(r *homev1.ApproveMoveRequest) {
				r.AccessToken = issueTo(t, m.key, "jordan", "editor", oneHousehold, time.Now())
			},
			refused(homev1.Refused_REASON_NO_ACCESS),
		},
		"someone the household doesn't know": {
			func(r *homev1.ApproveMoveRequest) {
				r.AccessToken = issueTo(t, m.key, "made up", "owner", oneHousehold, time.Now())
			},
			refused(homev1.Refused_REASON_UNKNOWN_DEVICE),
		},
		"no device": {
			func(r *homev1.ApproveMoveRequest) { r.Device = nil }, refused(homev1.Refused_REASON_UNKNOWN_DEVICE),
		},
		"a device on another connection": {
			func(r *homev1.ApproveMoveRequest) { r.Device = m.phone.Prove(m.phone.Start(), []byte("another")) },
			refused(homev1.Refused_REASON_UNKNOWN_DEVICE),
		},
		"another identity": {
			func(r *homev1.ApproveMoveRequest) { r.Device.DeviceKey = stranger.Public() },
			refused(homev1.Refused_REASON_UNKNOWN_DEVICE),
		},
		"no code": {
			func(r *homev1.ApproveMoveRequest) { r.Code = "" }, failed(homev1.Error_CODE_INVALID),
		},
	} {
		if answer := m.approve(t, m.to.MoveCode(), test.change); !test.isIt(answer) {
			t.Errorf("%s: got %v", name, answer)
		}
	}
	// One that began before the last of them, and one after.
	for range 2 {
		if progress := next(); progress != notApproved {
			t.Errorf("got %v", progress)
		}
	}
}

// A changed cloud can start a move to a computer of its own, while the owner looks at another one's code.
func TestAnotherComputerCantUseTheApproval(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	nextOfOwners := keepMoving(t, m.to, m.cloud)
	nextOfOwners()
	code := m.to.MoveCode()
	assign(t, m.to, &cloudv1.Assignment{TokenKeys: [][]byte{m.public}})

	thief := open(t, t.TempDir())
	server := httptest.NewServer(thief)
	defer server.Close()
	cloud := m.cloud
	cloud.Identity = newIdentity(t)
	source := &cloudv1.MoveSource{
		Url: m.fromURL, ChannelKey: m.cloud.source.GetChannelKey(), Token: moveToken(t, m.key, cloud.ID(), oneMove, "move"),
	}
	cloud.source = source
	assign(t, thief, m.movingIn(oneMove))
	next := keepMoving(t, thief, cloud)
	next()
	if answer := m.approve(t, code); answer.GetError().GetCode() != homev1.Error_CODE_INVALID {
		t.Errorf("got %v", answer)
	}
	// Its one guess is used up.
	for range 2 {
		if progress := next(); progress != notApproved {
			t.Errorf("got %v", progress)
		}
	}
	if left := arrivals(t, thief); len(left) > 0 {
		t.Errorf("got %v", left)
	}
}

// Its owner would hear that it failed, so it mustn't go on.
func TestAnApprovalEndsWithItsConnection(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	next := keepMoving(t, m.to, m.cloud)
	next()
	code := m.to.MoveCode()
	next() // so that there are seconds until the next try
	conn := dialHome(t, m.from, m.fromURL)
	if err := say(t.Context(), conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_ApproveMove{
		ApproveMove: &homev1.ApproveMoveRequest{
			AccessToken: issue(t, m.key, oneHousehold, time.Now()), Device: m.phone.Prove(m.phone.Start(), conn.Binding()),
			MoveId: oneMove, Code: code,
		},
	}}); err != nil {
		t.Fatal(err)
	}
	// Giving up on an answer closes the connection.
	ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
	defer cancel()
	if _, err := conn.Read(ctx); err == nil {
		t.Error("got an answer before the new computer used the code")
	}
	if progress := next(); progress != notApproved {
		t.Errorf("got %v", progress)
	}
}

// slowCloud doesn't take the report that a move was approved.
type slowCloud struct{ moveCloud }

func (c slowCloud) ReportMove(ctx context.Context, id string, progress cloudv1.MoveProgress) error {
	if progress == cloudv1.MoveProgress_MOVE_PROGRESS_COPYING {
		<-ctx.Done()
		return ctx.Err()
	}
	return c.moveCloud.ReportMove(ctx, id, progress)
}

func TestASlowCloudDoesntWasteTheCode(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	next := keepMovingWith(t, m.to, func(cloud moveCloud) MoveCloud { return slowCloud{cloud} }, m.cloud)
	next()
	if answer := m.approve(t, m.to.MoveCode()); answer.GetDone() == nil {
		t.Errorf("got %v", answer)
	}
	progress := next()
	for progress == notApproved {
		progress = next()
	}
	if progress != cloudv1.MoveProgress_MOVE_PROGRESS_READY {
		t.Errorf("got %v", progress)
	}
}

// A changed cloud could otherwise have the household's own computer replace its records with some that let a stranger in, who
// then restores a backup of the real ones there.
func TestAComputerWithApprovedMovesOnlyTakesRecordsForItsCode(t *testing.T) {
	t.Parallel()
	real := startApprovedMove(t)
	fake := startMove(t, t.TempDir())
	both := assignment(real.public, oneHousehold)
	both.MovingIn, both.MoveId = both.GetHousehold(), anotherMove
	assign(t, real.from, both)
	if _, moving, _ := real.from.startCopying(t.Context()); moving != nil {
		t.Error("would replace the records that it has open")
	}
	assign(t, real.from, real.movingIn(anotherMove))
	cloud := fake.cloud
	cloud.source = &cloudv1.MoveSource{
		Url: fake.fromURL, ChannelKey: fake.from.options.ChannelKey.Public(),
		Token: moveToken(t, fake.key, cloud.ID(), oneMove, "move"),
	}
	next := keepMoving(t, real.from, cloud)
	if progress := next(); progress != cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE {
		t.Errorf("got %v", progress)
	}
	if left := arrivals(t, real.from); len(left) > 0 {
		t.Errorf("got %v", left)
	}

	path, err := real.from.recordsPath(oneHousehold)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(path, path+beforeMove); err != nil {
		t.Fatal(err)
	}
	if hadIt, err := real.from.hadMovesApproved(t.Context(), oneHousehold); err != nil || !hadIt {
		t.Errorf("got %v and %v after a move that was cut off", hadIt, err)
	}
}

type countingCloud struct {
	moveCloud
	asked *atomic.Int32
}

func (c countingCloud) MoveSource(ctx context.Context, id string) (*cloudv1.MoveSource, error) {
	c.asked.Add(1)
	return c.moveCloud.MoveSource(ctx, id)
}

func TestTheCloudCantHurryTheTriesOfACode(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	var asked atomic.Int32
	next := keepMovingWith(t, m.to, func(cloud moveCloud) MoveCloud { return countingCloud{cloud, &asked} }, m.cloud)
	next()
	started := time.Now()
	for i := 0; time.Since(started) < tryCodeAfter/2; i++ {
		changed := m.movingIn(oneMove)
		changed.Tunnel = &cloudv1.Tunnel{Hostname: string(rune('a' + i%2))}
		assign(t, m.to, changed)
		time.Sleep(20 * time.Millisecond)
	}
	if tries := asked.Load(); tries != 1 {
		t.Errorf("tried %d times", tries)
	}
}

// unreliableCloud doesn't take the first reports.
type unreliableCloud struct {
	moveCloud
	failures int
}

func (c *unreliableCloud) ReportMove(ctx context.Context, id string, progress cloudv1.MoveProgress) error {
	if c.failures > 0 {
		c.failures--
		return errors.New("offline")
	}
	return c.moveCloud.ReportMove(ctx, id, progress)
}

func TestTheCloudHearsOfAnApprovalDuringTheCopy(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		start := func(failures int) (reports chan cloudv1.MoveProgress, stop func()) {
			reports = make(chan cloudv1.MoveProgress, 10)
			cloud := &unreliableCloud{moveCloud{reports: reports}, failures}
			return reports, reportCopying(t.Context(), cloud, oneMove)
		}
		reports, stop := start(2)
		time.Sleep(4*reportAgainAfter - time.Second)
		stop()
		if len(reports) != 2 || <-reports != copyingNow {
			t.Errorf("got %d reports, or another one", len(reports))
		}
		// It mustn't come after what's reported once the copy is done.
		reports, stop = start(1)
		synctest.Wait()
		stop()
		time.Sleep(time.Minute)
		if len(reports) != 0 {
			t.Error("reported it after the copy")
		}
	})
}

// Otherwise it would switch between that and "copying" for as long as nobody updates the new computer.
func TestAnApprovedMoveKeepsSayingWhatsWrong(t *testing.T) {
	t.Parallel()
	m := startApprovedMove(t)
	path, err := m.from.recordsPath(oneHousehold)
	if err != nil {
		t.Fatal(err)
	}
	conn, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = conn.Close() }()
	if _, err := conn.ExecContext(t.Context(), "INSERT INTO goose_db_version (version_id, is_applied) VALUES (99999, 1)"); err != nil {
		t.Fatal(err)
	}
	next := keepMoving(t, m.to, m.cloud)
	next()
	if answer := m.approve(t, m.to.MoveCode()); answer.GetDone() == nil {
		t.Fatalf("got %v", answer)
	}
	progress := next()
	for progress == notApproved || progress == copyingNow {
		progress = next()
	}
	if again := next(); progress != cloudv1.MoveProgress_MOVE_PROGRESS_RECORDS_TOO_NEW || again != progress {
		t.Errorf("got %v, then %v", progress, again)
	}
}

func TestAFullDiskDoesntLoseThatMovesNeedApproval(t *testing.T) {
	t.Parallel()
	for name, retry := range map[string]func(*Household) error{
		"while it's open":  func(h *Household) error { h.saveMovesApproved(t.Context()); return nil },
		"before a restart": func(h *Household) error { return h.Close() },
	} {
		path := filepath.Join(t.TempDir(), "household.db")
		h, err := OpenHousehold(t.Context(), HouseholdOptions{
			Path: path, Household: store.Household{ID: "h", Currency: "CAD", TimeZone: "America/Toronto"},
			SignIn: live.LocalSignIn{HouseholdID: "h"}, Channel: channel.Unencrypted, Version: "test",
		})
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = h.Close() }()
		conn, err := sql.Open("sqlite", path)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = conn.Close() }()
		run := func(query string) {
			t.Helper()
			if _, err := conn.ExecContext(t.Context(), query); err != nil {
				t.Fatal(err)
			}
		}
		run("CREATE TRIGGER full BEFORE UPDATE ON household BEGIN SELECT RAISE(ABORT, 'the disk is full'); END")
		if h.records.HaveMovesApproved(t.Context()) == nil {
			t.Fatal("saved it on a full disk")
		}
		run("DROP TRIGGER full")
		if err := retry(h); err != nil {
			t.Fatal(err)
		}
		if needsIt, err := store.NeedsMoveApproval(t.Context(), path); err != nil || !needsIt {
			t.Errorf("%s: got %v and %v", name, needsIt, err)
		}
	}
}
