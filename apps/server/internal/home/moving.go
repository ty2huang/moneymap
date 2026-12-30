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
	// The old server copies its whole database before it sends the first piece.
	firstPieceTimeout = 5 * time.Minute
	pieceTimeout      = time.Minute
	dialTimeout       = 30 * time.Second
)

// MoveCloud is the part of cloud.Link that moving needs.
type MoveCloud interface {
	MoveSource(ctx context.Context, moveID string) (*cloudv1.MoveSource, error)
	SignMove(binding []byte) []byte
	ReportMove(ctx context.Context, moveID string, progress cloudv1.MoveProgress) error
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
	for {
		var tryAgain <-chan time.Time
		if err := h.retryAssignmentSync(ctx); err != nil {
			slog.Warn("syncing the confirmed move", "error", err)
			tryAgain = time.After(tryAgainAfter)
		}
		if copyCtx, assignment, done := h.startCopying(ctx); assignment != nil {
			progress, err := h.copyRecords(copyCtx, cloud, assignment)
			done()
			if err != nil {
				slog.Warn("copying the records from the old computer", "error", err, "retryIn", tryAgainAfter)
			}
			// Without a connection it's sent after the next try.
			_ = cloud.ReportMove(ctx, assignment.GetMoveId(), progress)
			tryAgain = time.After(tryAgainAfter)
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
	if assignment.GetMovingIn() == nil {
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
	if _, err := os.Stat(arrival); err == nil {
		if err := h.options.Backups.StageArrival(ctx, assignment.GetMovingIn().GetId(), arrival, arrival+".backup"); err != nil {
			return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
		}
		// An earlier rename can have installed the file but failed to sync the data directory.
		if err := fileswap.SyncLocal(ctx, arrival); err != nil {
			return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
		}
		return cloudv1.MoveProgress_MOVE_PROGRESS_READY, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	source, err := cloud.MoveSource(ctx, assignment.GetMoveId())
	if err != nil {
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
	if err := download(ctx, cloud, source, arrival+partial); err != nil {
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
	stage := arrival + ".backup"
	if err := fileswap.RemoveAll(ctx, stage); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if err := h.options.Backups.StageArrival(ctx, assignment.GetMovingIn().GetId(), arrival+partial, stage); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if err := fileswap.RenameLocal(ctx, arrival+partial, arrival); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	slog.Info("copied the records from the old computer", "accounts", contents.Accounts, "transactions", contents.Transactions)
	return cloudv1.MoveProgress_MOVE_PROGRESS_READY, nil
}

func download(ctx context.Context, cloud MoveCloud, source *cloudv1.MoveSource, path string) (err error) {
	conn, socket, err := dial(ctx, source)
	if err != nil {
		return err
	}
	defer func() { _ = socket.CloseNow() }()
	request, err := proto.Marshal(&homev1.ClientMessage{RequestId: 1, Message: &homev1.ClientMessage_DownloadDatabase{
		DownloadDatabase: &homev1.DownloadDatabaseRequest{
			Token: source.GetToken(), Signature: cloud.SignMove(conn.Binding()),
		},
	}})
	if err != nil {
		return err
	}
	if err := conn.Write(ctx, request); err != nil {
		return err
	}

	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, file.Close()) }()
	sum := sha256.New()
	to := io.MultiWriter(file, sum)
	timeout := firstPieceTimeout
	for {
		chunk, err := readChunk(ctx, conn, timeout)
		if err != nil {
			return err
		}
		timeout = pieceTimeout
		if _, err := to.Write(chunk.GetData()); err != nil {
			return err
		}
		if chunk.GetDone() {
			if subtle.ConstantTimeCompare(sum.Sum(nil), chunk.GetSha256()) != 1 {
				return errors.New("the copy differs from the old computer's records")
			}
			return file.Sync()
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

func readChunk(ctx context.Context, conn channel.Conn, timeout time.Duration) (*homev1.DatabaseChunk, error) {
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
	chunk := message.GetDatabaseChunk()
	if chunk == nil {
		return nil, fmt.Errorf("the old computer refused: %s", message.GetRefused().GetReason())
	}
	return chunk, nil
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
	if err := h.options.Backups.CommitArrival(ctx, householdID, moveID, arrival, arrival+".backup"); err != nil {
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
	h.options.Backups.PublishArrival(ctx, moveID)
	return nil
}

// removeArrivals deletes copies for moves that were cancelled.
func (h *Home) removeArrivals(ctx context.Context, assignment *cloudv1.Assignment) error {
	exceptMoveID := ""
	if assignment.GetMovingIn() != nil {
		exceptMoveID = assignment.GetMoveId()
	}
	h.options.Backups.SetIncomingMove(exceptMoveID)
	files, err := filepath.Glob(filepath.Join(h.options.Dir, "household-*.db"+arriving+"*"))
	if err != nil {
		return err
	}
	for _, file := range files {
		if exceptMoveID != "" && strings.Contains(filepath.Base(file), arriving+exceptMoveID) {
			continue
		}
		if strings.HasSuffix(file, ".backup") {
			name := strings.TrimSuffix(filepath.Base(file), ".backup")
			household, move, ok := strings.Cut(strings.TrimPrefix(name, "household-"), ".db"+arriving)
			if !ok || !isUUID(household) || !isUUID(move) {
				continue
			}
			confirmed := assignment.GetHousehold().GetId() == household && assignment.GetMoveId() == move
			if h.options.Backups.RetainArrival(household, move, file, confirmed) {
				continue
			}
			if err := fileswap.RemoveAll(ctx, file); err != nil {
				slog.Warn("removing a staged backup", "error", err)
			}
		} else if err := fileswap.Remove(ctx, file); err != nil {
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
