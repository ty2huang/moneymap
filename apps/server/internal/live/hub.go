package live

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"sync"
	"time"

	"github.com/coder/websocket"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/backup"
	"github.com/ty2huang/moneymap/apps/server/internal/channel"
	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/recovery"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	defaultMaxPage = 1 << 20
	// An app gets its own edit twice, as the answer and as a live update, so this has to be well over two change sets.
	defaultMaxQueued = 4 * store.MaxChangeSetBytes

	defaultReportsEvery = time.Second
)

// Market is where the server looks up shares. market.Keeper is one.
type Market interface {
	Search(ctx context.Context, text string) ([]store.Security, error)
	// TradesChanged must not block.
	TradesChanged()
}

type Hub struct {
	store   *store.Store
	signIn  SignIn
	backups *backup.Backups
	market  Market
	// Nil in local mode.
	recovery *recovery.Recovery
	open     channel.Opener
	version  string
	origins  []string
	move     moveOut
	// How long an app waits for the new computer to use the code.
	approvalTimeout time.Duration

	maxPage int // bytes
	// An app with more bytes than this waiting is disconnected. It catches up when it reconnects.
	maxQueued int

	// Held across saving and passing on an edit, and across loading, so that apps get edits in order and miss none
	// between loading and the first live update.
	mu sync.Mutex
	// Apps that get live updates.
	live map[*session]*liveApp

	seq          uint64 // the last change set passed on
	reportsEvery time.Duration
	reportedAt   time.Time
	isReporting  bool // a ReportsChanged is on its way

	closing  context.Context
	close    context.CancelFunc
	sessions sync.WaitGroup
}

type liveApp struct {
	access Access
	place  *homev1.Presence // nil while they aren't on any page
}

// NewHub lets browsers in from the server's own web app, and from the web apps at origins, such as "https://example.com".
func NewHub(s *store.Store, signIn SignIn, open channel.Opener, backups *backup.Backups, market Market, recovery *recovery.Recovery, version string, origins ...string) *Hub {
	closing, cancel := context.WithCancel(context.Background())
	return &Hub{
		store: s, signIn: signIn, open: open, backups: backups, market: market, recovery: recovery, version: version, origins: origins,
		maxPage: defaultMaxPage, maxQueued: defaultMaxQueued,
		live: map[*session]*liveApp{}, reportsEvery: defaultReportsEvery, approvalTimeout: defaultApprovalTimeout, closing: closing, close: cancel,
	}
}

func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	socket, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: h.origins})
	if err != nil {
		return
	}
	h.mu.Lock()
	if h.closing.Err() != nil {
		h.mu.Unlock()
		_ = socket.Close(websocket.StatusGoingAway, "closing")
		return
	}
	h.sessions.Add(1)
	h.mu.Unlock()
	defer h.sessions.Done()

	newSession(h, socket).run(r.Context())
}

func (h *Hub) Close() {
	h.mu.Lock()
	h.close()
	h.mu.Unlock()
	h.sessions.Wait()
}

func (h *Hub) load(ctx context.Context, s *session, access Access, requestID uint32, req *homev1.LoadRequest) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	// Checked with mu held, so that DropOutdated misses no app that is just starting to get updates or saving an edit.
	if !h.stillAllows(access) {
		s.stop()
		return nil
	}
	loaded, err := h.store.Load(ctx, access.Member, req.GetEpoch(), req.GetSinceSeq())
	if err != nil {
		return err
	}
	s.queueLoad(requestID, pagesOf(loaded, h.maxPage))
	if app, ok := h.live[s]; ok {
		app.access = access
		return nil
	}
	h.live[s] = &liveApp{access: access}
	return h.tellAboutOthers(s)
}

func pagesOf(loaded *store.Loaded, maxPage int) []*homev1.LoadPage {
	page := &homev1.LoadPage{ReplacesAll: loaded.Everything}
	pages := []*homev1.LoadPage{page}
	size := 0
	pageFor := func(item proto.Message) *homev1.LoadPage {
		itemSize := proto.Size(item)
		if size > 0 && size+itemSize > maxPage {
			page, size = &homev1.LoadPage{}, 0
			pages = append(pages, page)
		}
		size += itemSize
		return page
	}
	for _, record := range loaded.Records {
		p := pageFor(record)
		p.Records = append(p.Records, record)
	}
	for _, set := range loaded.ChangeSets {
		p := pageFor(set)
		p.ChangeSets = append(p.ChangeSets, set)
	}
	page.Done, page.Seq = true, loaded.Seq
	return pages
}

func (h *Hub) commit(ctx context.Context, s *session, access Access, requestID uint32, req *homev1.CommitRequest) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !h.stillAllows(access) {
		s.stop()
		return nil
	}
	m := access.Member
	// If the app disconnects mid-save, everyone else must still hear about the edit.
	ctx = context.WithoutCancel(ctx)
	before, err := h.store.State(ctx, m)
	if err != nil {
		return err
	}
	commit := h.store.Commit
	if s.protocol < ownerProtocol {
		commit = h.store.CommitWithJointPlans
	}
	response, err := commit(ctx, m, req)
	if err != nil {
		return err
	}
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Commit{Commit: response}})

	set := response.GetChangeSet()
	if set.GetSeq() <= before.Seq {
		return nil
	}
	own, err := encodeChangeSet(set)
	if err != nil {
		return err
	}
	others := own
	if visible := store.VisibleTo("", set); visible != set {
		if others, err = encodeChangeSet(visible); err != nil {
			return err
		}
	}
	for other, theirs := range h.live {
		if theirs.access.Member.UserID == m.UserID {
			other.queue(own)
		} else {
			other.queue(others)
		}
	}
	h.seq = set.GetSeq()
	h.reportSoon()
	if slices.ContainsFunc(set.GetChanges(), func(c *homev1.RecordChange) bool { return c.GetRecord().GetTrade() != nil }) {
		h.market.TradesChanged()
	}
	return nil
}

func (h *Hub) report(ctx context.Context, m member.Member, msg *homev1.ClientMessage) (*homev1.ServerMessage, error) {
	switch request := msg.GetMessage().(type) {
	case *homev1.ClientMessage_GetBalances:
		answer, err := h.store.Balances(ctx, m)
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_Balances{Balances: answer}}, err
	case *homev1.ClientMessage_GetIncomeExpenses:
		answer, err := h.store.IncomeExpenses(ctx, m, request.GetIncomeExpenses.GetMode())
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_IncomeExpenses{IncomeExpenses: answer}}, err
	case *homev1.ClientMessage_GetNetWorth:
		answer, err := h.store.NetWorth(ctx, m, request.GetNetWorth.GetDaily())
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_NetWorth{NetWorth: answer}}, err
	case *homev1.ClientMessage_GetHoldings:
		answer, err := h.store.Holdings(ctx, m)
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_Holdings{Holdings: answer}}, err
	case *homev1.ClientMessage_GetContributionRoom:
		answer, err := h.store.ContributionRoom(ctx, m)
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_ContributionRoom{ContributionRoom: answer}}, err
	case *homev1.ClientMessage_ListActivity:
		answer, err := h.store.Activity(ctx, m, request.ListActivity.GetLimit())
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_Activity{Activity: answer}}, err
	case *homev1.ClientMessage_GetRecordHistory:
		answer, err := h.store.RecordHistory(ctx, m, request.GetRecordHistory.GetRecordId())
		return &homev1.ServerMessage{Message: &homev1.ServerMessage_RecordHistory{RecordHistory: answer}}, err
	default:
		return nil, fmt.Errorf("%T isn't a report", request)
	}
}

// ReportsChanged is for exchange rates and share prices, which change reports without an edit.
func (h *Hub) ReportsChanged() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.reportSoon()
}

func encodeChangeSet(set *homev1.ChangeSet) ([]byte, error) {
	return encode(0, &homev1.ServerMessage{Message: &homev1.ServerMessage_ChangeSet{ChangeSet: set}})
}

// reportSoon tells apps that reports have changed: right away, or once reportsEvery has passed since the last time.
func (h *Hub) reportSoon() {
	if h.isReporting {
		return
	}
	h.isReporting = true
	time.AfterFunc(time.Until(h.reportedAt.Add(h.reportsEvery)), func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		h.isReporting, h.reportedAt = false, time.Now()
		data, err := encode(0, &homev1.ServerMessage{Message: &homev1.ServerMessage_ReportsChanged{
			ReportsChanged: &homev1.ReportsChanged{Seq: h.seq},
		}})
		if err != nil {
			slog.Error("telling apps that reports have changed", "error", err)
			return
		}
		for app := range h.live {
			app.queue(data)
		}
	})
}

func (h *Hub) renewed(s *session, access Access) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if app, ok := h.live[s]; ok {
		app.access = access
	}
}

// DropOutdated disconnects apps whose access no longer counts. They can connect again with a new token.
func (h *Hub) DropOutdated() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for s, app := range h.live {
		if !h.stillAllows(app.access) {
			s.stop()
		}
	}
}

// IsInUse is whether any app has the records open.
func (h *Hub) IsInUse() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.live) > 0
}

func (h *Hub) leave(s *session) {
	h.mu.Lock()
	defer h.mu.Unlock()
	app, ok := h.live[s]
	if !ok {
		return
	}
	delete(h.live, s)
	if app.place != nil {
		app.place = nil
		h.tellOthers(s, app)
	}
}
