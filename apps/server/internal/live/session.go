package live

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	// Protocol is the newest version of the contract the server knows, and oldestProtocol the oldest it still speaks.
	Protocol       = 1
	oldestProtocol = 1

	helloTimeout = 10 * time.Second
	writeTimeout = 30 * time.Second
	pingEvery    = 20 * time.Second

	maxHello   = 64 << 10
	maxMessage = 32 << 20
	// An app this far behind is disconnected. When it reconnects, it catches up.
	maxQueued = 64 << 20
)

// session is one open app.
type session struct {
	hub  *Hub
	conn *websocket.Conn

	mu     sync.Mutex
	out    [][]byte
	queued int
	wake   chan struct{} // has something when out does
	stop   context.CancelFunc
}

func newSession(h *Hub, conn *websocket.Conn) *session {
	return &session{hub: h, conn: conn, wake: make(chan struct{}, 1), stop: func() {}}
}

func (s *session) run(ctx context.Context) {
	defer func() { _ = s.conn.CloseNow() }()
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	s.stop = stop
	defer context.AfterFunc(s.hub.closing, func() {
		_ = s.conn.Close(websocket.StatusGoingAway, "closing")
		stop()
	})()

	m, ok := s.hello(ctx)
	if !ok {
		return
	}
	defer s.hub.leave(s)

	written := make(chan struct{})
	go func() {
		defer close(written)
		defer stop()
		s.write(ctx)
	}()
	defer func() { stop(); <-written }()

	s.conn.SetReadLimit(maxMessage)
	for {
		msg, err := s.read(ctx)
		if err != nil {
			return
		}
		m = s.handle(ctx, m, msg)
	}
}

// hello signs the app in. It answers directly, because nothing else is being sent yet.
func (s *session) hello(ctx context.Context) (member.Member, bool) {
	ctx, cancel := context.WithTimeout(ctx, helloTimeout)
	defer cancel()
	s.conn.SetReadLimit(maxHello)
	msg, err := s.read(ctx)
	if err != nil {
		return member.Member{}, false
	}

	refuse := func(reason homev1.Refused_Reason) (member.Member, bool) {
		data, err := encode(msg.GetRequestId(), &homev1.ServerMessage{Message: &homev1.ServerMessage_Refused{
			Refused: &homev1.Refused{Reason: reason, ServerVersion: s.hub.version},
		}})
		if err == nil && s.conn.Write(ctx, websocket.MessageBinary, data) == nil {
			_ = s.conn.Close(websocket.StatusPolicyViolation, "refused")
		}
		return member.Member{}, false
	}

	hello := msg.GetHello()
	if hello == nil {
		_ = s.conn.Close(websocket.StatusPolicyViolation, "say hello first")
		return member.Member{}, false
	}
	if hello.GetProtocol() < oldestProtocol {
		return refuse(homev1.Refused_REASON_APP_TOO_OLD)
	}
	m, err := s.hub.signIn.Member(hello.GetAccessToken())
	if err != nil {
		return refuse(homev1.Refused_REASON_BAD_TOKEN)
	}
	welcome, err := s.welcome(ctx, m, min(hello.GetProtocol(), Protocol))
	if errors.Is(err, store.ErrWrongHousehold) {
		return refuse(homev1.Refused_REASON_NO_ACCESS)
	}
	if err != nil {
		slog.Error("welcoming an app", "error", err)
		return refuse(homev1.Refused_REASON_BUSY)
	}
	s.send(msg.GetRequestId(), welcome)
	return m, true
}

func (s *session) welcome(ctx context.Context, m member.Member, protocol uint32) (*homev1.ServerMessage, error) {
	state, err := s.hub.store.State(ctx, m)
	if err != nil {
		return nil, err
	}
	return &homev1.ServerMessage{Message: &homev1.ServerMessage_Welcome{Welcome: &homev1.Welcome{
		ServerVersion: s.hub.version, Protocol: protocol, Role: m.Role, Epoch: state.Epoch, Seq: state.Seq, Today: state.Today,
	}}}, nil
}

// handle answers one request, and returns who the app is signed in as after it.
func (s *session) handle(ctx context.Context, m member.Member, msg *homev1.ClientMessage) member.Member {
	id := msg.GetRequestId()
	var err error
	switch request := msg.GetMessage().(type) {
	case *homev1.ClientMessage_Load:
		err = s.hub.load(ctx, s, m, id, request.Load)
	case *homev1.ClientMessage_Commit:
		err = s.hub.commit(ctx, s, m, id, request.Commit)
	case *homev1.ClientMessage_RenewToken:
		renewed, signInErr := s.hub.signIn.Member(request.RenewToken.GetAccessToken())
		if signInErr != nil || renewed.UserID != m.UserID || renewed.HouseholdID != m.HouseholdID {
			s.sendError(id, homev1.Error_CODE_NOT_ALLOWED, "access_token")
			return m
		}
		m = renewed
		var welcome *homev1.ServerMessage
		if welcome, err = s.welcome(ctx, m, Protocol); err == nil {
			s.send(id, welcome)
		}
	case *homev1.ClientMessage_Presence:
		// Not passed on yet, and never answered.
	default:
		// Reports and the rest of the contract aren't built yet.
		s.sendError(id, homev1.Error_CODE_INVALID, "message")
	}

	switch {
	case err == nil || ctx.Err() != nil:
	case errors.Is(err, store.ErrReadOnly), errors.Is(err, store.ErrWrongHousehold):
		s.sendError(id, homev1.Error_CODE_NOT_ALLOWED, "")
	case errors.Is(err, store.ErrBadCommit):
		s.sendError(id, homev1.Error_CODE_INVALID, "commit")
	default:
		slog.Error("answering an app", "error", err)
		s.sendError(id, homev1.Error_CODE_INTERNAL, "")
	}
	return m
}

func (s *session) read(ctx context.Context) (*homev1.ClientMessage, error) {
	kind, data, err := s.conn.Read(ctx)
	if err != nil {
		return nil, err
	}
	msg := &homev1.ClientMessage{}
	if kind != websocket.MessageBinary || proto.Unmarshal(data, msg) != nil {
		_ = s.conn.Close(websocket.StatusUnsupportedData, "not a ClientMessage")
		return nil, errors.New("not a ClientMessage")
	}
	return msg, nil
}

func encode(requestID uint32, msg *homev1.ServerMessage) ([]byte, error) {
	msg.RequestId = requestID
	return proto.Marshal(msg)
}

func (s *session) sendError(requestID uint32, code homev1.Error_Code, field string) {
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Error{Error: &homev1.Error{Code: code, Field: field}}})
}

func (s *session) send(requestID uint32, msg *homev1.ServerMessage) {
	data, err := encode(requestID, msg)
	if err != nil {
		slog.Error("writing a message", "error", err)
		s.stop()
		return
	}
	s.queue(data)
}

// queue adds a message to what's waiting to be sent. It never waits, so one slow app can't hold up the others.
func (s *session) queue(data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.queued > maxQueued {
		s.stop()
		return
	}
	s.out = append(s.out, data)
	s.queued += len(data)
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *session) take() [][]byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.out
	s.out = nil
	return out
}

func (s *session) sent(n int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.queued -= n
}

// write sends what's queued, and checks now and then that the app is still there.
func (s *session) write(ctx context.Context) {
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	within := func(do func(context.Context) error) error {
		ctx, cancel := context.WithTimeout(ctx, writeTimeout)
		defer cancel()
		return do(ctx)
	}
	for {
		select {
		case <-ctx.Done():
			return
		case <-ping.C:
			if within(s.conn.Ping) != nil {
				return
			}
		case <-s.wake:
			for _, data := range s.take() {
				if within(func(ctx context.Context) error { return s.conn.Write(ctx, websocket.MessageBinary, data) }) != nil {
					return
				}
				s.sent(len(data))
			}
		}
	}
}
