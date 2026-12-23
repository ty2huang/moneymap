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
	// The household's records wait under this name until the cloud says that this server has the household.
	arrived = ".arriving"
	partial = arrived + ".part"

	tryAgainAfter = 10 * time.Second
	// The old server copies its whole database before it sends the first piece.
	firstPieceTimeout = 5 * time.Minute
	pieceTimeout      = time.Minute
	dialTimeout       = 30 * time.Second
)

// MoveCloud is the part of cloud.Link that moving needs.
type MoveCloud interface {
	MoveSource(ctx context.Context) (*cloudv1.MoveSource, error)
	SignMove(binding []byte) []byte
	ReportMove(ctx context.Context, householdID string, progress cloudv1.MoveProgress) error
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
		if copyCtx, moving, done := h.startCopying(ctx); moving != nil {
			progress, err := h.copyRecords(copyCtx, cloud, moving)
			done()
			if err != nil {
				slog.Warn("copying the records from the old computer", "error", err, "retryIn", tryAgainAfter)
			}
			// Without a connection it's sent after the next try.
			_ = cloud.ReportMove(ctx, moving.GetId(), progress)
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

func (h *Home) startCopying(ctx context.Context) (copyCtx context.Context, moving *cloudv1.AssignedHousehold, done func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	moving = h.assignment.Load().GetMovingIn()
	if moving == nil {
		return nil, nil, nil
	}
	ctx, cancel := context.WithCancel(ctx)
	h.copying = copying{cancel: cancel, done: make(chan struct{})}
	finished := h.copying.done
	return ctx, moving, func() { cancel(); close(finished) }
}

func (h *Home) copyRecords(
	ctx context.Context, cloud MoveCloud, moving *cloudv1.AssignedHousehold,
) (progress cloudv1.MoveProgress, err error) {
	path, err := h.recordsPath(moving.GetId())
	if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if _, err := os.Stat(path + arrived); err == nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_READY, nil
	}
	source, err := cloud.MoveSource(ctx)
	if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_COPYING, err
	}
	if source.GetUrl() == "" {
		return cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE, errors.New("the old computer is offline")
	}
	// One can be left from a power cut.
	if err := removeDatabase(ctx, path+partial); err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	defer func() {
		if err != nil {
			err = errors.Join(err, removeDatabase(context.WithoutCancel(ctx), path+partial))
		}
	}()
	if err := download(ctx, cloud, source, path+partial); err != nil {
		if fileErr := (*fs.PathError)(nil); errors.As(err, &fileErr) {
			return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
		}
		return cloudv1.MoveProgress_MOVE_PROGRESS_SOURCE_UNREACHABLE, err
	}
	contents, err := store.PrepareRestored(ctx, path+partial, describe(moving))
	if errors.Is(err, store.ErrNewerVersion) {
		return cloudv1.MoveProgress_MOVE_PROGRESS_RECORDS_TOO_NEW, err
	}
	if err != nil {
		return cloudv1.MoveProgress_MOVE_PROGRESS_FAILED, err
	}
	if err := fileswap.Rename(ctx, path+partial, path+arrived); err != nil {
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

// useArrival puts records that were copied here in place. This server may still have older ones, from when the household
// was here before, and keeps those under another name.
func (h *Home) useArrival(ctx context.Context, householdID string) error {
	path, err := h.recordsPath(householdID)
	if err != nil {
		return err
	}
	if _, err := os.Stat(path + arrived); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	if err := fileswap.Rename(ctx, path, path+".before-move"); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	// SQLite would apply these to the new database.
	if err := removeDatabase(ctx, path); err != nil {
		return err
	}
	return fileswap.Rename(ctx, path+arrived, path)
}

// removeArrivals deletes copies for moves that were cancelled.
func (h *Home) removeArrivals(ctx context.Context, exceptHouseholdID string) error {
	files, err := filepath.Glob(filepath.Join(h.options.Dir, "household-*.db"+arrived+"*"))
	if err != nil {
		return err
	}
	for _, file := range files {
		if exceptHouseholdID != "" && strings.HasPrefix(filepath.Base(file), "household-"+exceptHouseholdID) {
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
