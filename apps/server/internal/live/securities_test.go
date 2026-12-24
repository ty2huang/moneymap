package live

import (
	"context"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/google/uuid"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/market"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type fakeMarket struct {
	search  func(ctx context.Context, text string) ([]store.Security, error)
	changes atomic.Int32
}

func (f *fakeMarket) Search(ctx context.Context, text string) ([]store.Security, error) {
	return f.search(ctx, text)
}
func (f *fakeMarket) TradesChanged() { f.changes.Add(1) }

func use(m Market) func(*Hub) { return func(h *Hub) { h.market = m } }

func (a *app) searchFor(text string) uint32 {
	return a.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_SearchSecurities{
		SearchSecurities: &homev1.SearchSecuritiesRequest{Query: text, Limit: 1},
	}})
}

func (a *app) answerTo(id uint32) *homev1.ServerMessage {
	for {
		if msg := a.next(); msg.GetRequestId() == id {
			return msg
		}
	}
}

func TestSearchingForShares(t *testing.T) {
	telus := store.Security{Listing: store.Listing{Symbol: "T", Exchange: "TSX"}, Name: "TELUS"}
	url := startServer(t, use(&fakeMarket{search: func(_ context.Context, text string) ([]store.Security, error) {
		if text != "telus" {
			return nil, market.ErrUnavailable
		}
		return []store.Security{telus, {Listing: store.Listing{Symbol: "TU", Exchange: "NYSE"}}}, nil
	}}))
	sam := connect(t, url).signInAndLoad("sam")
	found := sam.answerTo(sam.searchFor(" telus ")).GetSecurities().GetSecurities()
	if len(found) != 1 || found[0].GetSymbol() != "T" || found[0].GetExchange() != "TSX" || found[0].GetName() != "TELUS" {
		t.Errorf("got %v", found)
	}
	if got := sam.answerTo(sam.searchFor("other")).GetError().GetCode(); got != homev1.Error_CODE_UNAVAILABLE {
		t.Errorf("got %v", got)
	}

	if got := sam.answerTo(sam.searchFor(strings.Repeat("é", longestQuery+1))).GetError(); got.GetCode() != homev1.Error_CODE_INVALID {
		t.Errorf("got %v", got)
	}

	dev := connect(t, url).signInAndLoad("dev")
	if got := dev.answerTo(dev.searchFor("telus")).GetError().GetCode(); got != homev1.Error_CODE_NOT_ALLOWED {
		t.Errorf("a viewer got %v", got)
	}
	if got := dev.answerTo(dev.searchFor("")); got.GetSecurities() == nil {
		t.Errorf("a viewer got %v", got)
	}
}

func TestSavingDoesNotWaitForASearch(t *testing.T) {
	ended := make(chan struct{})
	url := startServer(t, use(&fakeMarket{search: func(ctx context.Context, text string) ([]store.Security, error) {
		if text == "slow" {
			<-ctx.Done()
			close(ended)
			return nil, ctx.Err()
		}
		return nil, nil
	}}))
	jordan := connect(t, url).signInAndLoad("jordan")
	slow := jordan.searchFor("slow")
	saved := jordan.send(setPayee(jordan.anyTransaction().GetId(), "Meanwhile"))
	if got := jordan.answerTo(saved); got.GetCommit() == nil {
		t.Fatalf("got %v", got)
	}
	if got := jordan.answerTo(jordan.searchFor("")); got.GetSecurities() == nil {
		t.Fatalf("got %v", got)
	}
	select {
	case <-ended:
		t.Fatal("asking for the household's own shares ended the search")
	default:
	}
	next := jordan.searchFor("next")
	answers := map[uint32]*homev1.ServerMessage{}
	for answers[slow] == nil || answers[next] == nil {
		msg := jordan.next()
		answers[msg.GetRequestId()] = msg
	}
	if got := answers[slow].GetError().GetCode(); got != homev1.Error_CODE_UNAVAILABLE {
		t.Errorf("the search that was replaced got %v", got)
	}
	if answers[next].GetSecurities() == nil {
		t.Errorf("got %v", answers[next])
	}
}

func TestOnlyChangedTradesAskForPrices(t *testing.T) {
	shares := &fakeMarket{}
	jordan := connect(t, startServer(t, use(shares))).signInAndLoad("jordan")
	jordan.answerTo(jordan.send(setPayee(jordan.anyTransaction().GetId(), "Not a trade")))
	if got := shares.changes.Load(); got != 0 {
		t.Errorf("a transaction: got %d", got)
	}
	var trade *homev1.Record
	for _, record := range jordan.records {
		if record.GetTrade() != nil {
			trade = proto.CloneOf(record)
		}
	}
	trade.Id = uuid.NewString()
	jordan.answerTo(jordan.send(&homev1.ClientMessage{Message: &homev1.ClientMessage_Commit{Commit: &homev1.CommitRequest{
		CommitId: uuid.NewString(), Changes: []*homev1.Change{{Operation: homev1.Operation_OPERATION_CREATE, Record: trade}},
	}}}))
	// Another commit is only answered once the one before it is finished.
	jordan.answerTo(jordan.send(setPayee(jordan.anyTransaction().GetId(), "Again")))
	if got := shares.changes.Load(); got != 1 {
		t.Errorf("a trade: got %d", got)
	}
}
