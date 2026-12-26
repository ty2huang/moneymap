package live

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"log/slog"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"github.com/coder/websocket"

	"github.com/ty2huang/moneymap/apps/server/internal/fileswap"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// MaxDatabaseChunk is how much of a database is in one message.
const MaxDatabaseChunk = 256 << 10

// The new computer takes over within seconds of getting a copy that it can use. One that can't use it asks for others for
// as long as the move is on, which mustn't keep an owner from getting back in to cancel it. If it takes over later than
// this after all, its copy still has the owner's earlier identity. The cloud gives that one no tokens any more, and the
// owner gets back in at the new computer.
const takesOverWithin = 10 * time.Minute

type moveOut struct {
	path    string
	sending sync.Mutex
	// When the new computer first had all of a copy.
	sentAt atomic.Pointer[time.Time]
}

func (m *moveOut) isOn() bool { return m.path != "" }

func (m *moveOut) setSent() {
	now := time.Now()
	m.sentAt.CompareAndSwap(nil, &now)
}

func (m *moveOut) isTakingOver() bool {
	at := m.sentAt.Load()
	return at != nil && time.Since(*at) < takesOverWithin
}

// beforeSending runs a change that the new computer has to get too. It fails with errBusy if it's too late for that.
func (m *moveOut) beforeSending(change func() error) error {
	if !m.sending.TryLock() {
		return errBusy
	}
	defer m.sending.Unlock()
	if m.isTakingOver() {
		return errBusy
	}
	return change()
}

// MoveOut makes the hub refuse members, and lets another server copy the records instead. It has to be called before the
// hub is used. path is for the copy while it's being sent.
func (h *Hub) MoveOut(path string) { h.move.path = path }

func (s *session) download(ctx context.Context, requestID uint32, request *homev1.DownloadDatabaseRequest) {
	move := &s.hub.move
	if !move.isOn() || !move.sending.TryLock() {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BUSY)
		return
	}
	defer move.sending.Unlock()
	if err := s.hub.signIn.CheckMove(request, s.channel.Binding()); err != nil {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BAD_TOKEN)
		return
	}
	if err := s.sendDatabase(ctx, requestID, move.path); err != nil {
		slog.Error("sending the records to the new computer", "error", err)
		_ = s.socket.Close(websocket.StatusInternalError, "couldn't send the records")
		return
	}
	slog.Info("sent the records to the new computer")
	_ = s.socket.Close(websocket.StatusNormalClosure, "")
}

func (s *session) sendDatabase(ctx context.Context, requestID uint32, path string) (err error) {
	// One can be left from a power cut.
	if err := fileswap.Remove(ctx, path); err != nil {
		return err
	}
	defer func() { err = errors.Join(err, fileswap.Remove(context.WithoutCancel(ctx), path)) }()
	if err := s.hub.store.Snapshot(ctx, path); err != nil {
		return err
	}
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, file.Close()) }()

	sum := sha256.New()
	piece := make([]byte, MaxDatabaseChunk)
	for {
		n, err := io.ReadFull(file, piece)
		done := errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
		if err != nil && !done {
			return err
		}
		sum.Write(piece[:n])
		chunk := &homev1.DatabaseChunk{Data: piece[:n], Done: done}
		if done {
			chunk.Sha256 = sum.Sum(nil)
		}
		data, err := encode(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_DatabaseChunk{DatabaseChunk: chunk}})
		if err != nil {
			return err
		}
		if err := s.writeSoon(ctx, data); err != nil {
			return err
		}
		if done {
			// The new computer has it all now, even if removing the file fails.
			s.hub.move.setSent()
			return nil
		}
	}
}

func (s *session) writeSoon(ctx context.Context, data []byte) error {
	ctx, cancel := context.WithTimeout(ctx, writeTimeout)
	defer cancel()
	return s.channel.Write(ctx, data)
}
