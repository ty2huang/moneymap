package home

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	"github.com/ty2huang/moneymap/apps/server/internal/live"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/typedcode"
	cloudv1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/cloud/v1"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	// Followed by the move's id. The household's records wait under this name until the cloud says that this server has
	// the household.
	arriving = ".arriving-"
	partial  = ".part"
	// Records that this server had when the household moved here again.
	beforeMove = ".before-move"

	tryAgainAfter = 10 * time.Second
	// While an owner is probably about to type the code. The old computer has them wait until this one has tried it.
	//
	// Tries are never closer together than this. Each lets whoever the cloud says is the old computer guess the code once.
	tryCodeAfter = 3 * time.Second
	tryCodeFor   = 15 * time.Minute
	// The old server copies its whole database before it sends the first piece.
	firstPieceTimeout = 5 * time.Minute
	// It answers right away while it waits for the code.
	codeTimeout      = 15 * time.Second
	reportTimeout    = 5 * time.Second
	reportAgainAfter = 5 * time.Second
	pieceTimeout     = time.Minute
	dialTimeout      = 30 * time.Second
)

// MoveCloud is the part of cloud.Link that moving needs.
type MoveCloud interface {
	MoveSource(ctx context.Context, moveID string) (*cloudv1.MoveSource, error)
	SignMove(binding []byte) []byte
	ReportMove(ctx context.Context, moveID string, progress cloudv1.MoveProgress) error
}

var errNotApproved = errors.New("no owner has typed this computer's code for the move yet")

// moveCode is what an owner types in an app, so that the old computer sends its records to this one and no other.
type moveCode struct {
	moveID, code string
	// Since when the old computer waits for it. Zero if it doesn't, as far as this one knows.
	wantedSince time.Time
}

// MoveCode is empty unless the old computer waits for an owner to type it.
func (h *Home) MoveCode() string {
	current := h.moveCode.Load()
	if assignment := h.assignment.Load(); current == nil || current.wantedSince.IsZero() ||
		assignment.GetMovingIn() == nil || assignment.GetMoveId() != current.moveID {
		return ""
	}
	return current.code
}

// codeFor is only for RunMoves, like noteCode.
func (h *Home) codeFor(moveID string) moveCode {
	if current := h.moveCode.Load(); current != nil && current.moveID == moveID {
		return *current
	}
	made := moveCode{moveID: moveID, code: typedcode.New()}
	h.moveCode.Store(&made)
	return made
}

// noteCode remembers if the old computer waits for the code, and since when it has.
func (h *Home) noteCode(moveID string, isWanted bool) (since time.Time) {
	current := h.codeFor(moveID)
	if !isWanted {
		current.wantedSince = time.Time{}
	} else if current.wantedSince.IsZero() {
		current.wantedSince = time.Now()
	}
	h.moveCode.Store(&current)
	return current.wantedSince
}

// copying is the copy being made now, or the last one.
type copying struct {
	cancel context.CancelFunc
	done   chan struct{}
}

func (c copying) stop() {
	if c.cancel != nil {
		c.cancel()
		<-c.done
	}
}

// RunMoves copies the records of a household that is moving to this server, until ctx ends.
func (h *Home) RunMoves(ctx context.Context, cloud MoveCloud) error {
	var lastTry time.Time
	for {
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(time.Until(lastTry.Add(tryCodeAfter))):
		}
		var tryAgain <-chan time.Time
		if err := h.retryAssignmentSync(ctx); err != nil {
			slog.Warn("syncing the confirmed move", "error", err)
			tryAgain = time.After(tryAgainAfter)
		}
		if copyCtx, assignment, done := h.startCopying(ctx); assignment != nil {
			lastTry = time.Now()
			progress, err := h.copyRecords(copyCtx, cloud, assignment)
			done()
			wait := tryAgainAfter
			if errors.Is(err, errNotApproved) {
				if since := h.noteCode(assignment.GetMoveId(), true); time.Since(since) < tryCodeFor {
					wait = tryCodeAfter
				}
			} else if err != nil {
				slog.Warn("copying the records from the old computer", "error", err, "retryIn", wait)
			}
			// Without a connection it's sent after the next try.
			_ = cloud.ReportMove(ctx, assignment.GetMoveId(), progress)
			tryAgain = time.After(wait)
		}
		select {
		case <-ctx.Done():
			return nil
		case <-h.mayMove:
		case <-tryAgain:
		}
	}
}

// startCopying gives the assignment with the move, or nil if there's none.
func (h *Home) startCopying(ctx context.Context) (copyCtx context.Context, assignment *cloudv1.Assignment, done func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	assignment = h.assignment.Load()
	// The records that this server has open can't also come from elsewhere. A copy that's here from before the household had
	// moves approved could otherwise take their place afterwards.
	if assignment.GetMovingIn() == nil || h.household != nil {
		return nil, nil, nil
	}
	ctx, cancel := context.WithCancel(ctx)
	h.copying = copying{cancel: cancel, done: make(chan struct{})}
	finished := h.copying.done
	return ctx, assignment, func() { cancel(); close(finished) }
}

func (h *Home) copyRecords(
	ctx context.Context, cloud MoveCloud, assignment *cloudv1.Assignment,
) (progress cloudv1.MoveProgress, err error) {
	arrival, err := h.arrivalPath(assignment.GetMovingIn().GetId(), assignment.GetMoveId())
	if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if _, err := os.Stat(arrival); errors.Is(err, fs.ErrNotExist) {
		if progress, err := h.fetchRecords(ctx, cloud, assignment, arrival); err != nil {
			return progress, err
		}
	} else if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if err := h.options.Backups.StageArrival(ctx, assignment.GetMovingIn().GetId(), assignment.GetMoveId(), arrival); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	// The old computer lets go of the records after this. An earlier try can have renamed the file without this working.
	if err := fileswap.SyncLocal(ctx, arrival); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	return cloudv1.MoveProgress_MOVE_PROGRESS_READY, nil
}

func (h *Home) fetchRecords(
	ctx context.Context, cloud MoveCloud, assignment *cloudv1.Assignment, arrival string,
) (progress cloudv1.MoveProgress, err error) {
	source, err := cloud.MoveSource(ctx, assignment.GetMoveId())
	if err != nil {
		if h.MoveCode() != "" {
			slog.Warn("asking the cloud where the old computer is", "error", err)
			return cloudv1.MoveProgress_MOVE_PROGRESS_NOT_APPROVED, errNotApproved
		}
		return cloudv1.MoveProgress_MOVE_PROGRESS_COPYING, err
	}
	if source.GetUrl() == "" {
		return cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE, errors.New("the old computer is offline")
	}
	// One can be left from a power cut.
	if err := removeDatabase(ctx, arrival+partial); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, removeDatabase(context.WithoutCancel(ctx), arrival+partial))
		}
	}()
	mustAsk, err := h.hadMovesApproved(ctx, assignment.GetMovingIn().GetId())
	if err != nil {
		slog.Warn("reading the records from before the move", "error", err)
		mustAsk = true
	}
	from := oldComputer{
		cloud: cloud, source: source, code: h.codeFor(assignment.GetMoveId()).code, mustAsk: mustAsk,
		isAsking: h.MoveCode() != "",
	}
	stopReporting := func() {}
	defer func() { stopReporting() }()
	from.onApproved = func() {
		h.noteCode(assignment.GetMoveId(), false)
		// A code also counts for the tries after it. What went wrong with the last one says more then.
		if !from.isAsking {
			return
		}
		stopReporting = reportCopying(ctx, cloud, assignment.GetMoveId())
	}
	if err := from.download(ctx, arrival+partial); err != nil {
		if errors.Is(err, errNotApproved) {
			return cloudv1.MoveProgress_MOVE_PROGRESS_NOT_APPROVED, err
		}
		if fileErr := (*fs.PathError)(nil); errors.As(err, &fileErr) {
			return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
		}
		return cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE, err
	}
	contents, err := store.PrepareRestored(ctx, arrival+partial, describe(assignment.GetMovingIn()), false)
	if errors.Is(err, store.ErrNewerVersion) {
		return cloudv1.MoveProgress_MOVE_PROGRESS_RECORDS_TOO_NEW, err
	}
	if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if err := fileswap.RenameLocal(ctx, arrival+partial, arrival); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	slog.Info("copied the records from the old computer", "accounts", contents.Accounts, "transactions", contents.Transactions)
	return cloudv1.MoveProgress_MOVE_PROGRESS_READY, nil
}

// reportCopying tells the cloud while the records are on their way, so that owners aren't asked for a code that no longer
// shows. A later report can only follow once stop has returned. It repeats itself, because one can get lost without an error,
// and the cloud ignores those that say nothing new.
func reportCopying(ctx context.Context, cloud MoveCloud, moveID string) (stop func()) {
	stopping, stopped := make(chan struct{}), make(chan struct{})
	report := func() {
		ctx, cancel := context.WithTimeout(ctx, reportTimeout)
		defer cancel()
		_ = cloud.ReportMove(ctx, moveID, cloudv1.MoveProgress_MOVE_PROGRESS_COPYING)
	}
	go func() {
		defer close(stopped)
		for {
			report()
			select {
			case <-ctx.Done():
				return
			case <-stopping:
				return
			case <-time.After(reportAgainAfter):
			}
		}
	}()
	return func() {
		// Doesn't cancel a report, because that would close the connection to the cloud.
		close(stopping)
		<-stopped
	}
}

// hadMovesApproved is about the records that this server already has of the household. If useArrival was cut off, only those
// under the other name are left.
func (h *Home) hadMovesApproved(ctx context.Context, householdID string) (bool, error) {
	path, err := h.recordsPath(householdID)
	if err != nil {
		return false, err
	}
	for _, records := range []string{path, path + beforeMove} {
		if needsIt, err := store.NeedsMoveApproval(ctx, records); err != nil || needsIt {
			return needsIt, err
		}
	}
	return false, nil
}

type oldComputer struct {
	cloud  MoveCloud
	source *cloudv1.MoveSource
	code   string
	// isAsking is whether it waited for the code the last time, as far as this server knows.
	isAsking bool
	// mustAsk refuses records that come without it asking for the code.
	mustAsk    bool
	onApproved func()
}

func (o oldComputer) download(ctx context.Context, path string) (err error) {
	conn, socket, err := dial(ctx, o.source)
	if err != nil {
		return err
	}
	defer func() { _ = socket.CloseNow() }()
	started, err := live.MoveCode.Start(o.code, conn.Binding())
	if err != nil {
		return err
	}
	if err := say(ctx, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_DownloadDatabase{
		DownloadDatabase: &homev1.DownloadDatabaseRequest{
			Token: o.source.GetToken(), Signature: o.cloud.SignMove(conn.Binding()), Cpace: started.CPace,
		},
	}}); err != nil {
		return err
	}
	timeout := firstPieceTimeout
	if o.isAsking {
		timeout = codeTimeout
	}
	first, err := readAnswer(ctx, conn, timeout)
	if err != nil {
		return err
	}
	check := first.GetDownloadDatabase()
	// The old computer doesn't ask if it's an older version or the household only uses apps that can't approve moves. A
	// changed cloud could pretend that too, but always refusing it would keep those from moving at all. See "What it doesn't
	// protect against" in docs/encryption.md.
	//
	// Records that are here already say if the household has moves approved. Without this, made-up ones could take their
	// place, let in a stranger, and have this server restore a backup of the real ones for them.
	if check == nil && o.mustAsk {
		return errors.New("the old computer didn't ask for the code, although this household has moves approved")
	}
	if check != nil {
		confirmation, wrong := started.Finish(check.GetCpace(), check.GetConfirmation())
		// Without one, this tells the old computer that the owner typed another code.
		if err := say(ctx, conn, &homev1.ClientMessage{Message: &homev1.ClientMessage_FinishDownload{
			FinishDownload: &homev1.FinishDownloadRequest{Confirmation: confirmation},
		}}); err != nil {
			return errors.Join(wrong, err)
		}
		if wrong != nil {
			return errors.Join(errNotApproved, wrong)
		}
		o.onApproved()
		if first, err = readAnswer(ctx, conn, firstPieceTimeout); err != nil {
			return err
		}
	}

	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, file.Close()) }()
	sum := sha256.New()
	to := io.MultiWriter(file, sum)
	for answer := first; ; {
		chunk := answer.GetDatabaseChunk()
		if chunk == nil {
			return fmt.Errorf("the old computer sent %T instead of its records", answer.GetMessage())
		}
		if _, err := to.Write(chunk.GetData()); err != nil {
			return err
		}
		if chunk.GetDone() {
			if subtle.ConstantTimeCompare(sum.Sum(nil), chunk.GetSha256()) != 1 {
				return errors.New("the copy differs from the old computer's records")
			}
			return file.Sync()
		}
		if answer, err = readAnswer(ctx, conn, pieceTimeout); err != nil {
			return err
		}
	}
}

func dial(ctx context.Context, source *cloudv1.MoveSource) (channel.Conn, *websocket.Conn, error) {
	ctx, cancel := context.WithTimeout(ctx, dialTimeout)
	defer cancel()
	socket, _, err := websocket.Dial(ctx, source.GetUrl()+"/ws", nil)
	if err != nil {
		return nil, nil, err
	}
	// The encryption and the message around a piece need a little more.
	socket.SetReadLimit(2 * live.MaxDatabaseChunk)
	conn, err := channel.Dial(ctx, socket, source.GetChannelKey())
	if err != nil {
		return nil, nil, errors.Join(err, socket.CloseNow())
	}
	return conn, socket, nil
}

func say(ctx context.Context, conn channel.Conn, message *homev1.ClientMessage) error {
	message.RequestId = 1
	data, err := proto.Marshal(message)
	if err != nil {
		return err
	}
	return conn.Write(ctx, data)
}

func readAnswer(ctx context.Context, conn channel.Conn, timeout time.Duration) (*homev1.ServerMessage, error) {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	data, err := conn.Read(ctx)
	if err != nil {
		return nil, err
	}
	message := &homev1.ServerMessage{}
	if err := proto.Unmarshal(data, message); err != nil {
		return nil, err
	}
	switch refused := message.GetRefused(); {
	case refused.GetReason() == homev1.Refused_REASON_NOT_APPROVED:
		return nil, errNotApproved
	case refused != nil:
		return nil, fmt.Errorf("the old computer refused: %s", refused.GetReason())
	}
	return message, nil
}

func (h *Home) arrivalPath(householdID, moveID string) (string, error) {
	path, err := h.recordsPath(householdID)
	if err != nil {
		return "", err
	}
	if !isUUID(moveID) {
		return "", fmt.Errorf("the move's id %q isn't a UUID", moveID)
	}
	return path + arriving + moveID, nil
}

// useArrival puts records that this move copied here in place, unless that was done before. This server may still have
// older ones, from when the household was here before, and keeps those under another name.
func (h *Home) useArrival(ctx context.Context, householdID, moveID string) error {
	if moveID == "" {
		return nil
	}
	arrival, err := h.arrivalPath(householdID, moveID)
	if err != nil {
		return err
	}
	if _, err := os.Stat(arrival); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	path, err := h.recordsPath(householdID)
	if err != nil {
		return err
	}
	if err := fileswap.Rename(ctx, path, path+beforeMove); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	// SQLite would apply these to the new database.
	if err := removeDatabase(ctx, path); err != nil {
		return err
	}
	if err := fileswap.RenameLocal(ctx, arrival, path); err != nil {
		if !errors.Is(err, fileswap.ErrNotDurable) {
			return err
		}
		// The incoming database already has its live name. The assignment write will
		// also sync this directory, but repeating the swap would displace the new records.
		if err := fileswap.SyncLocal(ctx, path); err != nil {
			slog.Warn("the installed database may not survive a power cut", "error", err)
		}
	}
	return nil
}

// removeArrivals deletes copies for moves that were cancelled.
func (h *Home) removeArrivals(ctx context.Context, exceptMoveID string) error {
	files, err := filepath.Glob(filepath.Join(h.options.Dir, "household-*.db"+arriving+"*"))
	if err != nil {
		return err
	}
	for _, file := range files {
		if exceptMoveID != "" && strings.Contains(filepath.Base(file), arriving+exceptMoveID) {
			continue
		}
		if err := fileswap.Remove(ctx, file); err != nil {
			return err
		}
	}
	return nil
}

func removeDatabase(ctx context.Context, path string) error {
	return errors.Join(fileswap.Remove(ctx, path), fileswap.Remove(ctx, path+"-wal"), fileswap.Remove(ctx, path+"-shm"))
}

// IsMovingIn says if a household is on its way to this server.
func (h *Home) IsMovingIn() bool { return h.assignment.Load().GetMovingIn() != nil }

// IsMoving says if a household is on its way to this server or from it.
func (h *Home) IsMoving() bool { return h.IsMovingIn() || h.assignment.Load().GetMovingOut() != nil }
