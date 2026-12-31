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
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	"github.com/ty2huang/moneymap/apps/server/internal/typedcode"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// MaxDatabaseChunk is how much of a database is in one message.
const MaxDatabaseChunk = 256 << 10

// The new computer takes over within seconds of getting a copy that it can use. One that can't use it asks for others for
// as long as the move is on, which mustn't keep an owner from getting back in to cancel it. If it takes over later than
// this after all, its copy still has the owner's earlier identity. The cloud gives that one no tokens any more, and the
// owner gets back in at the new computer.
const takesOverWithin = 10 * time.Minute

const (
	// The new computer tries again every few seconds while it isn't approved. The app waits a little longer than this.
	defaultApprovalTimeout = 20 * time.Second
	checkTimeout           = 10 * time.Second
)

// MoveCode is how the new computer shows the old one that an owner typed its code there, and the other way round.
var MoveCode = typedcode.Exchange{Starter: "new", Answerer: "old", Purpose: "moneymap-approve-move\n"}

var (
	errNoComputer = errors.New("the new computer didn't use the code")
	errNoMove     = errors.New("the household isn't moving, or it's another move")
	errBadCode    = errors.New("not a code that a computer shows")
)

// approval is an owner's, for the computer that shows the code. It's gone after one wrong guess, so whoever is between the
// computers can't try more codes than owners type.
type approval struct {
	code string
	// Gets how the first try went.
	outcome chan error
	// These need moveOut.approving. A computer has shown that it has the code, or none did in time and the app has heard so.
	isUsed, isOver bool
}

func (a *approval) tell(outcome error) {
	select {
	case a.outcome <- outcome:
	default: // an earlier try worked, and the app has heard of it
	}
}

type moveOut struct {
	id, path string

	approving sync.Mutex
	approved  *approval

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

// put replaces the last approval, whose app then hears that no computer used it. If one did, and this has the same code, it
// already does what this one is for.
func (m *moveOut) put(next *approval) {
	m.approving.Lock()
	defer m.approving.Unlock()
	if last := m.approved; last != nil {
		if last.isUsed && last.code == next.code {
			next.tell(nil)
			return
		}
		last.tell(errNoComputer)
	}
	m.approved = next
}

// take also removes the approval, so that only one computer at a time can try it. giveBack returns it.
func (m *moveOut) take() *approval {
	m.approving.Lock()
	defer m.approving.Unlock()
	taken := m.approved
	m.approved = nil
	return taken
}

// giveBack keeps the approval for other tries, after one that worked. It's false if the app has given up on it.
func (m *moveOut) giveBack(taken *approval) bool {
	m.approving.Lock()
	defer m.approving.Unlock()
	if taken.isOver {
		return false
	}
	taken.isUsed = true
	taken.tell(nil)
	switch waiting := m.approved; {
	case waiting == nil:
		m.approved = taken
	case waiting.code == taken.code:
		waiting.tell(nil)
		m.approved = taken
	}
	return true
}

// giveUp ends an approval that no computer has tried, and otherwise gives how that went.
func (m *moveOut) giveUp(old *approval) error {
	m.approving.Lock()
	defer m.approving.Unlock()
	select {
	case outcome := <-old.outcome:
		return outcome
	default:
	}
	old.isOver = true
	if m.approved == old {
		m.approved = nil
	}
	return errNoComputer
}

// MoveOut makes the hub refuse members, and lets another server copy the records instead, for the move with this id. It has
// to be called before the hub is used. path is for the copy while it's being sent.
func (h *Hub) MoveOut(id, path string) { h.move.id, h.move.path = id, path }

// approveMove takes the place of hello for an owner who types the code that the new computer shows.
func (s *session) approveMove(ctx context.Context, requestID uint32, request *homev1.ApproveMoveRequest) {
	err := s.waitForMove(ctx, request)
	switch {
	case err == nil:
		_ = s.answerNow(ctx, requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Done{Done: &homev1.Done{}}})
		_ = s.socket.Close(websocket.StatusNormalClosure, "")
	case errors.Is(err, ErrBadToken):
		s.refuse(ctx, requestID, homev1.Refused_REASON_BAD_TOKEN)
	case errors.Is(err, errOwnersOnly):
		s.refuse(ctx, requestID, homev1.Refused_REASON_NO_ACCESS)
	case errors.Is(err, store.ErrUnknownDevice):
		s.refuse(ctx, requestID, homev1.Refused_REASON_UNKNOWN_DEVICE)
	case errors.Is(err, errNoMove):
		s.failNow(ctx, requestID, &homev1.Error{Code: homev1.Error_CODE_NOT_FOUND, Field: "move_id"})
	case errors.Is(err, errBadCode), errors.Is(err, typedcode.ErrWrong):
		s.failNow(ctx, requestID, &homev1.Error{Code: homev1.Error_CODE_INVALID, Field: "code"})
	case errors.Is(err, errNoComputer):
		s.failNow(ctx, requestID, &homev1.Error{Code: homev1.Error_CODE_UNAVAILABLE})
	default:
		slog.Error("approving a move", "error", err)
		s.failNow(ctx, requestID, &homev1.Error{Code: homev1.Error_CODE_INTERNAL})
	}
}

// waitForMove returns once a computer has tried the code.
func (s *session) waitForMove(ctx context.Context, request *homev1.ApproveMoveRequest) error {
	move := &s.hub.move
	access, err := s.hub.signIn.Check(request.GetAccessToken())
	if err != nil {
		return errors.Join(ErrBadToken, err)
	}
	if access.Member.Role != homev1.Role_ROLE_OWNER {
		return errOwnersOnly
	}
	if request.GetDevice() == nil {
		return store.ErrUnknownDevice
	}
	if !move.isOn() || request.GetMoveId() != move.id {
		return errNoMove
	}
	if _, err := s.meet(ctx, access, request.GetDevice()); err != nil {
		return err
	}
	s.haveMovesApproved(ctx)
	if !typedcode.IsCode(request.GetCode()) {
		return errBadCode
	}
	given := &approval{code: request.GetCode(), outcome: make(chan error, 1)}
	move.put(given)
	// Nothing else comes from the app, so this only ends early once the connection is lost.
	ctx = s.socket.CloseRead(ctx)
	select {
	case outcome := <-given.outcome:
		return outcome
	case <-time.After(s.hub.approvalTimeout):
	case <-ctx.Done():
	}
	return move.giveUp(given)
}

// isApproved has the new computer show that it's the one whose code an owner typed. It has answered the request if not.
func (s *session) isApproved(ctx context.Context, requestID uint32, request *homev1.DownloadDatabaseRequest) bool {
	move := &s.hub.move
	given := move.take()
	if given == nil {
		if s.hub.store.MovesNeedApproval() {
			s.refuse(ctx, requestID, homev1.Refused_REASON_NOT_APPROVED)
			return false
		}
		return true
	}
	err := s.checkCode(ctx, requestID, request.GetCpace(), given.code)
	if err == nil && move.giveBack(given) {
		return true
	}
	slog.Warn("a computer that wants the records didn't show in time that it has the code", "error", err)
	given.tell(err)
	_ = s.socket.Close(websocket.StatusPolicyViolation, "not approved")
	return false
}

func (s *session) checkCode(ctx context.Context, requestID uint32, message []byte, code string) error {
	ctx, cancel := context.WithTimeout(ctx, checkTimeout)
	defer cancel()
	answered, err := MoveCode.Answer(code, s.channel.Binding(), message)
	if err != nil {
		return err
	}
	if err := s.answerNow(ctx, requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_DownloadDatabase{
		DownloadDatabase: &homev1.DownloadDatabaseResponse{Cpace: answered.CPace, Confirmation: answered.Confirmation},
	}}); err != nil {
		return errors.Join(errNoComputer, err)
	}
	msg, err := s.read(ctx)
	if err != nil {
		return errors.Join(errNoComputer, err)
	}
	return answered.Check(msg.GetFinishDownload().GetConfirmation())
}

func (s *session) download(ctx context.Context, requestID uint32, request *homev1.DownloadDatabaseRequest) {
	move := &s.hub.move
	if !move.isOn() {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BUSY)
		return
	}
	if err := s.hub.signIn.CheckMove(request, s.channel.Binding()); err != nil {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BAD_TOKEN)
		return
	}
	if !s.isApproved(ctx, requestID, request) {
		return
	}
	if !move.sending.TryLock() {
		s.refuse(ctx, requestID, homev1.Refused_REASON_BUSY)
		return
	}
	defer move.sending.Unlock()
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
	// The new computer has to know it too, and an earlier try can have failed to save it.
	if s.hub.store.MovesNeedApproval() {
		if err := s.hub.store.HaveMovesApproved(ctx); err != nil {
			return err
		}
	}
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

func (s *session) answerNow(ctx context.Context, requestID uint32, message *homev1.ServerMessage) error {
	data, err := encode(requestID, message)
	if err != nil {
		return err
	}
	return s.writeSoon(ctx, data)
}

func (s *session) failNow(ctx context.Context, requestID uint32, problem *homev1.Error) {
	_ = s.answerNow(ctx, requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Error{Error: problem}})
	_ = s.socket.Close(websocket.StatusPolicyViolation, "it can't do that")
}

func (s *session) writeSoon(ctx context.Context, data []byte) error {
	ctx, cancel := context.WithTimeout(ctx, writeTimeout)
	defer cancel()
	return s.channel.Write(ctx, data)
}
