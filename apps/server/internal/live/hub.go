package live

import (
	"context"
	"net/http"
	"sync"

	"github.com/coder/websocket"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const pageSize = 2000

type Hub struct {
	store   *store.Store
	signIn  SignIn
	version string

	// Held across saving and passing on an edit, and across loading, so that apps get edits in order and miss none
	// between loading and the first live update.
	mu   sync.Mutex
	live map[*session]struct{}

	closing context.Context
	close   context.CancelFunc
	open    sync.WaitGroup
}

func NewHub(s *store.Store, signIn SignIn, version string) *Hub {
	closing, cancel := context.WithCancel(context.Background())
	return &Hub{store: s, signIn: signIn, version: version, live: map[*session]struct{}{}, closing: closing, close: cancel}
}

func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionNoContextTakeover})
	if err != nil {
		return
	}
	h.mu.Lock()
	if h.closing.Err() != nil {
		h.mu.Unlock()
		_ = conn.Close(websocket.StatusGoingAway, "closing")
		return
	}
	h.open.Add(1)
	h.mu.Unlock()
	defer h.open.Done()

	newSession(h, conn).run(r.Context())
}

func (h *Hub) Close() {
	h.mu.Lock()
	h.close()
	h.mu.Unlock()
	h.open.Wait()
}

func (h *Hub) load(ctx context.Context, s *session, m member.Member, requestID uint32, req *homev1.LoadRequest) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	loaded, err := h.store.Load(ctx, m, req.GetEpoch(), req.GetSinceSeq())
	if err != nil {
		return err
	}
	page := &homev1.LoadPage{ReplacesAll: loaded.Everything, ChangeSets: loaded.ChangeSets}
	records := loaded.Records
	for len(records) > pageSize {
		page.Records, records = records[:pageSize], records[pageSize:]
		s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_LoadPage{LoadPage: page}})
		page = &homev1.LoadPage{}
	}
	page.Records, page.Done, page.Seq = records, true, loaded.Seq
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_LoadPage{LoadPage: page}})
	h.live[s] = struct{}{}
	return nil
}

func (h *Hub) commit(ctx context.Context, s *session, m member.Member, requestID uint32, req *homev1.CommitRequest) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	// If the app disconnects mid-save, everyone else must still hear about the edit.
	ctx = context.WithoutCancel(ctx)
	before, err := h.store.State(ctx, m)
	if err != nil {
		return err
	}
	response, err := h.store.Commit(ctx, m, req)
	if err != nil {
		return err
	}
	s.send(requestID, &homev1.ServerMessage{Message: &homev1.ServerMessage_Commit{Commit: response}})

	set := response.GetChangeSet()
	if set.GetSeq() <= before.Seq {
		return nil
	}
	data, err := encode(0, &homev1.ServerMessage{Message: &homev1.ServerMessage_ChangeSet{ChangeSet: set}})
	if err != nil {
		return err
	}
	for other := range h.live {
		other.queue(data)
	}
	return nil
}

func (h *Hub) leave(s *session) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.live, s)
}
