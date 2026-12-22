// Package live talks to apps over WebSockets: it signs them in, sends them the records, saves their edits and passes
// each saved edit on to everyone else.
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

// Records in one LoadPage.
const pageSize = 2000

// Hub is every app connected to one household's records.
type Hub struct {
	store   *store.Store
	signIn  SignIn
	version string

	// Held while saving and passing on an edit, and while loading. So every app gets edits in order, and none can be
	// missed between loading and the first live update.
	mu   sync.Mutex
	live map[*session]struct{} // the ones that have loaded

	closing context.Context
	close   context.CancelFunc
	open    sync.WaitGroup
}

// NewHub returns a hub for the records in s. version is the server's own.
func NewHub(s *store.Store, signIn SignIn, version string) *Hub {
	closing, cancel := context.WithCancel(context.Background())
	return &Hub{store: s, signIn: signIn, version: version, live: map[*session]struct{}{}, closing: closing, close: cancel}
}

// ServeHTTP connects an app. Pages from other websites are refused, because browsers say where a page came from.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{CompressionMode: websocket.CompressionNoContextTakeover})
	if err != nil {
		return // Accept has answered.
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

// Close disconnects every app and waits for them to finish what they were doing.
func (h *Hub) Close() {
	h.mu.Lock()
	h.close()
	h.mu.Unlock()
	h.open.Wait()
}

// load queues what the app is missing, then keeps it up to date from there.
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

// commit saves an edit, answers the app that made it, and passes it on to every app that has loaded.
func (h *Hub) commit(ctx context.Context, s *session, m member.Member, requestID uint32, req *homev1.CommitRequest) error {
	h.mu.Lock()
	defer h.mu.Unlock()
	// Once it has started, finish even if the app leaves, so that everyone else hears about it.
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
		return nil // Nothing was saved, or it was saved and passed on before.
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
