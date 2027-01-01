package live

import (
	"context"
	"errors"
	"log/slog"
	"math"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/google/uuid"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	// Protocol is the newest version of the contract that this server knows. session.proto lists them.
	Protocol = 6
	// Every server works with the apps of all earlier versions, because people get new servers first.
	oldestProtocol = 1
	// The first one whose apps show which device they're on.
	deviceProtocol = 3
	// Older apps don't ask who owns a registered account.
	ownerProtocol = 4
	// The first one whose apps can approve a move.
	approvalProtocol = 5

	helloTimeout = 10 * time.Second
	writeTimeout = 30 * time.Second
	pingEvery    = 20 * time.Second

	// Enough for an identity with as many statements as it can have.
	maxHello   = 512 << 10
	maxMessage = 32 << 20

	forever = time.Duration(math.MaxInt64)
)

type session struct {
	id       string // new for each connection, and shown to other members
	hub      *Hub
	socket   *websocket.Conn
	channel  channel.Conn // over socket, and nil until it's open
	protocol uint32       // the app's

	mu      sync.Mutex
	out     []outgoing
	queued  int  // bytes of data in out, without load pages
	loading bool // a load has pages in out
	wake    chan struct{}
	stop    context.CancelFunc
	end     *time.Timer

	// The search that's still running, if any. Only one runs at a time.
	stopSearch context.CancelFunc
	// Answers that would take too long to make the app's other messages wait for them.
	answers sync.WaitGroup
}

// outgoing has either data or a page. Pages are encoded only when they're sent, so that a load takes little more memory
// than its records, however slow the app is.
type outgoing struct {
	data      []byte
	requestID uint32
	page      *homev1.LoadPage
}

func newSession(h *Hub, socket *websocket.Conn) *session {
	return &session{
		id:         uuid.NewString(),
		hub:        h,
		socket:     socket,
		wake:       make(chan struct{}, 1),
		stop:       func() {},
		stopSearch: func() {},
	}
}

func (s *session) run(ctx context.Context) {
	defer func() { _ = s.socket.CloseNow() }()
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	s.stop = stop
	defer context.AfterFunc(s.hub.closing, func() {
		_ = s.socket.Close(websocket.StatusGoingAway, "closing")
		stop()
	})()

	access, ok := s.hello(ctx)
	if !ok {
		return
	}
	defer s.hub.leave(s)
	s.end = time.AfterFunc(forever, func() {
		_ = s.socket.Close(websocket.StatusPolicyViolation, "the access token ran out")
		stop()
	})
	defer s.end.Stop()
	s.endAt(access.Ends)

	written := make(chan struct{})
	go func() {
		defer close(written)
		defer stop()
		s.write(ctx)
	}()
	defer func() { stop(); <-written }()
	defer func() { stop(); s.answers.Wait() }()

	s.socket.SetReadLimit(maxMessage)
	for {
		msg, err := s.read(ctx)
		if err != nil {
			return
		}
		if !s.hub.stillAllows(access) {
			return
		}
		access = s.handle(ctx, access, msg)
	}
}

func (s *session) endAt(ends time.Time) {
	if ends.IsZero() {
		s.end.Reset(forever)
		return
	}
	s.end.Reset(time.Until(ends))
}

func (s *session) hello(ctx context.Context) (Access, bool) {
	oneOffCtx := ctx
	ctx, cancel := context.WithTimeout(ctx, helloTimeout)
	defer cancel()
	s.socket.SetReadLimit(maxHello)
	opened, err := s.hub.open(ctx, s.socket)
	if err != nil {
		s.refuseUnencrypted(ctx, err)
		return Access{}, false
	}
	s.channel = opened
	msg, err := s.read(ctx)
	if err != nil {
		return Access{}, false
	}
	if request := msg.GetDownloadDatabase(); request != nil {
		s.download(oneOffCtx, msg.GetRequestId(), request)
		return Access{}, false
	}
	if request := msg.GetRecover(); request != nil {
		s.recover(ctx, msg.GetRequestId(), request)
		return Access{}, false
	}
	if request := msg.GetApproveMove(); request != nil {
		s.approveMove(oneOffCtx, msg.GetRequestId(), request)
		return Access{}, false
	}
	refuse := func(reason homev1.Refused_Reason) (Access, bool) {
		s.refuse(ctx, msg.GetRequestId(), reason)
		return Access{}, false
	}

	hello := msg.GetHello()
	if hello == nil {
		_ = s.socket.Close(websocket.StatusPolicyViolation, "say hello first")
		return Access{}, false
	}
	if hello.GetProtocol() < oldestProtocol {
		return refuse(homev1.Refused_REASON_APP_TOO_OLD)
	}
	if s.hub.move.isOn() {
		return refuse(homev1.Refused_REASON_BUSY)
	}
	access, err := s.hub.signIn.Check(hello.GetAccessToken())
	if err != nil {
		return refuse(homev1.Refused_REASON_BAD_TOKEN)
	}
	access, err = s.meet(ctx, access, hello.GetDevice())
	if errors.Is(err, store.ErrUnknownDevice) {
		if hello.GetProtocol() < deviceProtocol {
			return refuse(homev1.Refused_REASON_APP_TOO_OLD)
		}
		return refuse(homev1.Refused_REASON_UNKNOWN_DEVICE)
	}
	if err != nil {
		slog.Error("checking a device", "error", err)
		return refuse(homev1.Refused_REASON_BUSY)
	}
	s.protocol = hello.GetProtocol()
	if s.protocol >= approvalProtocol && access.Device != nil {
		s.haveMovesApproved(ctx)
	}
	welcome, err := s.welcome(ctx, access.Member, min(hello.GetProtocol(), Protocol))
	if errors.Is(err, store.ErrWrongHousehold) {
		return refuse(homev1.Refused_REASON_NO_ACCESS)
	}
	if err != nil {
		slog.Error("welcoming an app", "error", err)
		return refuse(homev1.Refused_REASON_BUSY)
	}
	s.send(msg.GetRequestId(), welcome)
	return access, true
}

// haveMovesApproved lets the app in even if that can't be saved, so that people can still see their records when the disk is
// full. home.Household tries again.
func (s *session) haveMovesApproved(ctx context.Context) {
	if err := s.hub.store.HaveMovesApproved(ctx); err != nil {
		slog.Error("remembering that moves need approval", "error", err)
	}
}

func (s *session) refuse(ctx context.Context, requestID uint32, reason homev1.Refused_Reason) {
	data, err := encode(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Refused{
		Refused: &homev1.Refused{Reason: reason, ServerVersion: s.hub.version},
	}})
	if err == nil && s.channel.Write(ctx, data) == nil {
		_ = s.socket.Close(websocket.StatusPolicyViolation, "refused")
	}
}

// refuseUnencrypted tells apps from before there was encryption to update, in the only way that they can read.
func (s *session) refuseUnencrypted(ctx context.Context, err error) {
	msg := &homev1.ClientMessage{}
	if app := (*channel.UnencryptedError)(nil); errors.As(err, &app) && proto.Unmarshal(app.Said, msg) == nil && msg.GetHello() != nil {
		if s.channel, err = channel.Unencrypted(ctx, s.socket); err == nil {
			s.refuse(ctx, msg.GetRequestId(), homev1.Refused_REASON_APP_TOO_OLD)
			return
		}
	}
	_ = s.socket.Close(websocket.StatusPolicyViolation, "not encrypted to this server")
}

func (s *session) welcome(ctx context.Context, m member.Member, protocol uint32) (*homev1.ServerMessage, error) {
	state, err := s.hub.store.State(ctx, m)
	if err != nil {
		return nil, err
	}
	welcome := &homev1.Welcome{
		ServerVersion: s.hub.version, Protocol: protocol, Role: m.Role, Epoch: state.Epoch, Seq: state.Seq, Today: state.Today,
		TimeZone: state.TimeZone,
	}
	for _, span := range state.Clock {
		welcome.Clock = append(welcome.Clock, &homev1.ClockSpan{Since: timestamppb.New(span.Since), UtcOffsetSeconds: int32(span.Offset)})
	}
	return &homev1.ServerMessage{Message: &homev1.ServerMessage_Welcome{Welcome: welcome}}, nil
}

func (s *session) handle(ctx context.Context, access Access, msg *homev1.ClientMessage) Access {
	m := access.Member
	id := msg.GetRequestId()
	var err error
	switch request := msg.GetMessage().(type) {
	case *homev1.ClientMessage_Load:
		err = s.hub.load(ctx, s, access, id, request.Load)
	case *homev1.ClientMessage_Commit:
		err = s.hub.commit(ctx, s, access, id, request.Commit)
	case *homev1.ClientMessage_GetBalances, *homev1.ClientMessage_GetIncomeExpenses, *homev1.ClientMessage_GetNetWorth,
		*homev1.ClientMessage_GetHoldings, *homev1.ClientMessage_GetContributionRoom, *homev1.ClientMessage_ListActivity,
		*homev1.ClientMessage_GetRecordHistory:
		var answer *homev1.ServerMessage
		if answer, err = s.hub.report(ctx, m, msg); err == nil {
			s.send(id, answer)
		}
	case *homev1.ClientMessage_SearchSecurities:
		err = s.searchSecurities(ctx, m, id, request.SearchSecurities)
	case *homev1.ClientMessage_GetServerStatus:
		err = s.sendServerStatus(ctx, m, id)
	case *homev1.ClientMessage_SetBackupSchedule:
		if err = s.hub.setBackupSchedule(ctx, m, request.SetBackupSchedule.GetSchedule()); err == nil {
			err = s.sendServerStatus(ctx, m, id)
		}
	case *homev1.ClientMessage_ListBackups:
		err = s.listBackups(ctx, m, id)
	case *homev1.ClientMessage_StartBackup:
		if err = s.hub.startTask(m, request.StartBackup.GetTaskId(), ""); err == nil {
			err = s.sendServerStatus(ctx, m, id)
		}
	case *homev1.ClientMessage_StartRestore:
		if request.StartRestore.GetBackupId() == "" {
			s.sendError(id, homev1.Error_CODE_INVALID, "backup_id")
		} else if err = s.hub.startTask(m, request.StartRestore.GetTaskId(), request.StartRestore.GetBackupId()); err == nil {
			err = s.sendServerStatus(ctx, m, id)
		}
	case *homev1.ClientMessage_CreateInvite:
		err = s.createInvite(ctx, access, id, request.CreateInvite)
	case *homev1.ClientMessage_AdmitPerson:
		err = s.admitPerson(ctx, access, id, request.AdmitPerson)
	case *homev1.ClientMessage_RenewToken:
		renewed, signInErr := s.hub.signIn.Check(request.RenewToken.GetAccessToken())
		if signInErr != nil || renewed.Member.UserID != m.UserID || renewed.Member.HouseholdID != m.HouseholdID ||
			access.Device != nil && !renewed.isFor(access.Device, access.Identity) {
			s.sendError(id, homev1.Error_CODE_NOT_ALLOWED, "access_token")
			return access
		}
		renewed.Device, renewed.Identity = access.Device, access.Identity
		access = renewed
		s.hub.renewed(s, access)
		s.endAt(access.Ends)
		var welcome *homev1.ServerMessage
		if welcome, err = s.welcome(ctx, access.Member, Protocol); err == nil {
			s.send(id, welcome)
		}
	case *homev1.ClientMessage_Presence:
		s.hub.moved(s, request.Presence)
	default:
		s.sendError(id, homev1.Error_CODE_INVALID, "message")
	}

	switch {
	case err == nil || ctx.Err() != nil:
	case errors.Is(err, store.ErrReadOnly), errors.Is(err, store.ErrWrongHousehold), errors.Is(err, errOwnersOnly),
		errors.Is(err, store.ErrUnknownDevice):
		s.sendError(id, homev1.Error_CODE_NOT_ALLOWED, "")
	case errors.Is(err, store.ErrNoInvite):
		s.sendError(id, homev1.Error_CODE_NOT_FOUND, "invite_key")
	case errors.Is(err, store.ErrNotInvited):
		s.sendError(id, homev1.Error_CODE_INVALID, "signature")
	case errors.Is(err, store.ErrBadCommit):
		s.sendError(id, homev1.Error_CODE_INVALID, "commit")
	case errors.Is(err, backup.ErrBadSchedule):
		s.sendError(id, homev1.Error_CODE_INVALID, "schedule")
	case errors.Is(err, errBadTaskID):
		s.sendError(id, homev1.Error_CODE_INVALID, "task_id")
	case errors.Is(err, backup.ErrBusy):
		s.sendError(id, homev1.Error_CODE_BUSY, "")
	default:
		slog.Error("answering an app", "error", err)
		s.sendError(id, homev1.Error_CODE_INTERNAL, "")
	}
	return access
}

func (s *session) read(ctx context.Context) (*homev1.ClientMessage, error) {
	data, err := s.channel.Read(ctx)
	if err != nil {
		return nil, err
	}
	msg := &homev1.ClientMessage{}
	if proto.Unmarshal(data, msg) != nil {
		_ = s.socket.Close(websocket.StatusUnsupportedData, "not a ClientMessage")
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

// queue must never block: the hub calls it while holding its lock.
func (s *session) queue(data []byte) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.queued > s.hub.maxQueued {
		s.stop()
		return
	}
	s.out = append(s.out, outgoing{data: data})
	s.queued += len(data)
	s.wakeWriter()
}

func (s *session) queueLoad(requestID uint32, pages []*homev1.LoadPage) {
	s.mu.Lock()
	defer s.mu.Unlock()
	// Pages don't count towards maxQueued, so asking for loads faster than they're sent has to be stopped here.
	if s.loading {
		s.stop()
		return
	}
	s.loading = true
	for _, page := range pages {
		s.out = append(s.out, outgoing{requestID: requestID, page: page})
	}
	s.wakeWriter()
}

func (s *session) wakeWriter() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

func (s *session) take() []outgoing {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.out
	s.out = nil
	return out
}

func (s *session) sent(message outgoing) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.queued -= len(message.data)
}

func (s *session) finishLoading() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.loading = false
}

func (o outgoing) encode() ([]byte, error) {
	if o.page == nil {
		return o.data, nil
	}
	return encode(o.requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_LoadPage{LoadPage: o.page}})
}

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
			if within(s.socket.Ping) != nil {
				return
			}
		case <-s.wake:
			for _, message := range s.take() {
				data, err := message.encode()
				if err != nil {
					slog.Error("writing a page", "error", err)
					return
				}
				if message.page.GetDone() {
					// Before the page is written, because the app can ask for another load as soon as it arrives.
					s.finishLoading()
				}
				if within(func(ctx context.Context) error { return s.channel.Write(ctx, data) }) != nil {
					return
				}
				s.sent(message)
			}
		}
	}
}
