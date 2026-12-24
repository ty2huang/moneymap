package market

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
	"golang.org/x/time/rate"
	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const e8 = 100_000_000

var (
	xeqt  = store.Listing{Symbol: "XEQT", Exchange: "TSX"}
	owner = member.Member{UserID: "u", HouseholdID: "h", Role: homev1.Role_ROLE_OWNER}
)

// A page that says 400 instead of an answer.
const refused = "refused"

// fakeYahoo answers by path and query, and with a 404 for anything else.
type fakeYahoo struct {
	*Yahoo
	answers map[string]string
	asked   []string
}

func startYahoo(t *testing.T, answers map[string]string) *fakeYahoo {
	t.Helper()
	fake := &fakeYahoo{answers: answers}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		what := strings.TrimPrefix(r.URL.Path, "/v8/finance/chart/")
		if r.URL.Query().Has("q") {
			what = r.URL.Query().Get("q")
		}
		since := ""
		if from, err := strconv.ParseInt(r.URL.Query().Get("period1"), 10, 64); err == nil {
			since = " since " + time.Unix(from, 0).UTC().Format(time.DateOnly)
		}
		fake.asked = append(fake.asked, what+since)
		if r.Header.Get("User-Agent") != userAgent {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		answer, ok := fake.answers[what]
		if !ok {
			w.WriteHeader(http.StatusNotFound)
		}
		if answer == refused {
			w.WriteHeader(http.StatusBadRequest)
		}
		_, _ = io.WriteString(w, answer)
	}))
	t.Cleanup(server.Close)
	fake.Yahoo = NewYahoo(server.URL)
	fake.pace = rate.NewLimiter(rate.Inf, 1)
	return fake
}

func (f *fakeYahoo) takeAsked() []string {
	asked := f.asked
	f.asked = nil
	return asked
}

// Shortened from a real answer of 2026-12-23, where the day before still had no price.
const nvidia = `{"chart":{"error":null,"result":[{
	"meta":{"currency":"USD","symbol":"NVDA","instrumentType":"EQUITY","longName":"NVIDIA Corporation","shortName":"NVIDIA","gmtoffset":-18000},
	"timestamp":[1717680600,1717767000,1718026200,1718112600],
	"events":{"splits":{"1718026200":{"date":1718026200,"denominator":1.0,"numerator":10.0,"splitRatio":"10:1"}}},
	"indicators":{"quote":[{"close":[120.99800109863281,120.88800048828125,121.79000091552734,null]}]}
}]}}`

func TestPricesAreFromBeforeLaterSplits(t *testing.T) {
	yahoo := startYahoo(t, map[string]string{"NVDA": nvidia})
	listing := store.Listing{Symbol: "NVDA", Exchange: "NASDAQ"}
	security, closes, err := yahoo.Closes(t.Context(), listing, time.Unix(1717421400, 0))
	if err != nil {
		t.Fatal(err)
	}
	if want := (store.Security{Listing: listing, Name: "NVIDIA Corporation", Currency: "USD"}); security != want {
		t.Errorf("got %v", security)
	}
	want := []store.Close{{On: "2024-06-06", E8: 1209_98000000}, {On: "2024-06-07", E8: 1208_88000000}, {On: "2024-06-10", E8: 121_79000000}}
	if !slices.Equal(closes, want) {
		t.Errorf("got %v, want %v", closes, want)
	}
}

func TestAnswersWithoutPrices(t *testing.T) {
	yahoo := startYahoo(t, map[string]string{
		"EMPTY.TO":   `{"chart":{"result":[{"meta":{"currency":"CAD","instrumentType":"ETF","longName":null,"shortName":"Short"},"indicators":{"quote":[{}]}}]}}`,
		"PAGE.TO":    `<html>`,
		"REFUSED.TO": refused,
		"FUND.TO":    `{"chart":{"result":[{"meta":{"instrumentType":"MUTUALFUND"},"timestamp":[1],"indicators":{"quote":[{"close":[1]}]}}]}}`,
		"NONE.TO":    `{"chart":{"result":[]}}`,
		"UNEVEN.TO":  `{"chart":{"result":[{"timestamp":[1,2],"indicators":{"quote":[{"close":[1]}]}}]}}`,
		"STRANGE.TO": `{"chart":{"result":[{"meta":{"instrumentType":"ETF"},"timestamp":[1,2],"indicators":{"quote":[{"close":[-1,0]}]}}]}}`,
	})
	for symbol, want := range map[string]error{
		"EMPTY": nil, "STRANGE": nil, "PAGE": ErrUnavailable, "NONE": errNoUse, "UNEVEN": errNoUse, "GONE": errUnknown, "REFUSED": errNoUse, "FUND": errUnknown,
	} {
		security, closes, err := yahoo.Closes(t.Context(), store.Listing{Symbol: symbol, Exchange: "TSX"}, time.Now())
		if !errors.Is(err, want) || len(closes) > 0 {
			t.Errorf("%s: got %v, %v", symbol, closes, err)
		}
		if symbol == "EMPTY" && security.Name != "Short" {
			t.Errorf("got %v", security)
		}
	}
	if _, _, err := yahoo.Closes(t.Context(), store.Listing{Symbol: "ABC", Exchange: "LSE"}, time.Now()); !errors.Is(err, errUnknown) {
		t.Errorf("got %v", err)
	}
}

func TestRoundsOffNoise(t *testing.T) {
	for price, want := range map[float64]int64{
		14.130000114440918: 14_13000000, 22.315000534057617: 22_31500000, 0.0450000017881393: 4500000,
		5431.2001953125: 5431_20000000, 0: 0, -1: 0, 1e12: 0,
	} {
		if got := toE8(price); got != want {
			t.Errorf("%v: got %d, want %d", price, got, want)
		}
	}
}

func TestSymbolsOnYahoo(t *testing.T) {
	for _, test := range []struct{ symbol, exchange, code, want string }{
		{"XEQT", "TSX", "TOR", "XEQT.TO"},
		{"RCI.B", "TSX", "TOR", "RCI-B.TO"},
		{"PNG", "TSXV", "VAN", "PNG.V"},
		{"BRK.B", "NYSE", "NYQ", "BRK-B"},
		{"AAPL", "NASDAQ", "NMS", "AAPL"},
		{"BCE.PR.A", "TSX", "TOR", "BCE-PA.TO"},
		{"BAC.PR.F", "NYSE", "NYQ", "BAC-PF"},
		{"ENB.PF.A", "TSX", "TOR", "ENB-PFA.TO"},
	} {
		listing := store.Listing{Symbol: test.symbol, Exchange: test.exchange}
		if got, ok := yahooSymbol(listing); !ok || got != test.want {
			t.Errorf("got %q for %v", got, listing)
		}
		if got, ok := listingOf(test.want, test.code); !ok || got != listing {
			t.Errorf("got %v for %q", got, test.want)
		}
	}
}

func TestNames(t *testing.T) {
	for _, test := range []struct{ kind, long, short, want string }{
		{"EQUITY", "Shopify Inc.", "SHOPIFY INC", "Shopify Inc."},
		{"EQUITY", "Apple Inc.", "APPLE CDR (CAD HEDGED)", "APPLE CDR (CAD HEDGED)"},
		{"EQUITY", "BCE Inc.", "BCE FIRST PR SHARES SERIES AA", "BCE FIRST PR SHARES SERIES AA"},
		{"ETF", "A Preferred Share Fund", "A PREF SHR FUND", "A Preferred Share Fund"},
		{"EQUITY", "Enbridge Inc.", "ENBRIDGE INC PREF SERIES 9", "ENBRIDGE INC PREF SERIES 9"},
		{"ETF", "", " Short ", "Short"},
	} {
		if got := nameOf(test.kind, test.long, test.short); got != test.want {
			t.Errorf("got %q for %q and %q", got, test.long, test.short)
		}
	}
}

func TestSearch(t *testing.T) {
	quote := func(symbol, exchange, kind, name string) string {
		return fmt.Sprintf(`{"symbol":%q,"exchange":%q,"quoteType":%q,"shortname":%q}`, symbol, exchange, kind, name)
	}
	yahoo := startYahoo(t, map[string]string{
		"T": `{"quotes":[` + strings.Join([]string{
			quote("T", "NYQ", "EQUITY", "AT&T"), quote("B0=F", "NYM", "FUTURE", "Propane"), quote("TSLA", "NMS", "EQUITY", "Tesla"),
			quote("BCZ.F", "FRA", "EQUITY", "Telus in Frankfurt"),
		}, ",") + `]}`,
		"T.TO":               `{"quotes":[` + quote("T.TO", "TOR", "EQUITY", "TELUS") + `]}`,
		"RCI-B":              `{"quotes":[]}`,
		"RCI-B.TO":           `{"quotes":[` + quote("RCI-B.TO", "TOR", "EQUITY", "Rogers") + `]}`,
		"RY":                 `{"quotes":[` + quote("RY", "NYQ", "EQUITY", "Royal") + `,` + quote("RY.TO", "TOR", "EQUITY", "Royal") + `]}`,
		"VANGUARD ALL-EQUIT": `{"quotes":[` + quote("VEQT.TO", "TOR", "ETF", "Vanguard") + `]}`,
	})
	for text, want := range map[string]struct {
		found string
		asked int
	}{
		"t":                  {"TSX:T NYSE:T NASDAQ:TSLA", 2},
		"rci.b":              {"TSX:RCI.B", 2},
		"ry":                 {"NYSE:RY TSX:RY", 1},
		"TSX: rci.b":         {"TSX:RCI.B", 1},
		"LSE:ABC":            {"", 0},
		"vanguard all-equit": {"TSX:VEQT", 1},
		"nothing at all":     {"", 1},
	} {
		list, err := yahoo.Search(t.Context(), text)
		var found []string
		for _, security := range list {
			found = append(found, security.Exchange+":"+security.Symbol)
		}
		if asked := yahoo.takeAsked(); err != nil || strings.Join(found, " ") != want.found || len(asked) != want.asked {
			t.Errorf("%s: got %v, %v after asking %v", text, found, err, asked)
		}
	}
}

func TestASearchThatHalfFailsFindsNothing(t *testing.T) {
	yahoo := startYahoo(t, map[string]string{"T": `{"quotes":[{"symbol":"T","exchange":"NYQ","quoteType":"EQUITY"}]}`, "T.TO": "<html>"})
	if list, err := yahoo.Search(t.Context(), "T"); !errors.Is(err, ErrUnavailable) || len(list) > 0 {
		t.Errorf("got %v, %v", list, err)
	}
}

func TestStaysQuietAfterTooManyRequests(t *testing.T) {
	asked := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		asked++
		w.Header().Set("Retry-After", "120")
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	defer server.Close()
	yahoo := NewYahoo(server.URL)
	for range 3 {
		if _, err := yahoo.Search(t.Context(), "two words"); !errors.Is(err, ErrUnavailable) {
			t.Errorf("got %v", err)
		}
	}
	if quiet := time.Until(yahoo.quietUntil); asked != 1 || quiet < 110*time.Second {
		t.Errorf("asked %d times, and quiet for %v", asked, quiet)
	}
}

func TestErrorsLeaveOutTheShare(t *testing.T) {
	_, err := NewYahoo("http://127.0.0.1:1").Search(t.Context(), "secret")
	if err == nil || strings.Contains(err.Error(), "secret") {
		t.Errorf("got %v", err)
	}
}

type household struct {
	*store.Store
	t       *testing.T
	account string
}

func openHousehold(t *testing.T) *household {
	t.Helper()
	records, err := store.Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), store.Household{
		ID: "h", Currency: "CAD", TimeZone: "America/Toronto",
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = records.Close() })
	h := &household{Store: records, t: t, account: uuid.NewString()}
	h.save(&homev1.Record{Id: h.account, Kind: &homev1.Record_Account{Account: &homev1.Account{
		Name: "Trading", Type: homev1.AccountType_ACCOUNT_TYPE_NON_REGISTERED, Currency: homev1.Currency_CURRENCY_CAD, StartOn: "2026-01-01",
	}}})
	return h
}

func (h *household) save(record *homev1.Record) {
	h.t.Helper()
	response, err := h.Commit(h.t.Context(), owner, &homev1.CommitRequest{
		CommitId: uuid.NewString(), Changes: []*homev1.Change{{Operation: homev1.Operation_OPERATION_CREATE, Record: record}},
	})
	if err != nil || response.GetChangeSet() == nil {
		h.t.Fatalf("got %v, %v", response, err)
	}
}

func (h *household) trade(of store.Listing, on string, side homev1.Side) {
	h.t.Helper()
	h.save(&homev1.Record{Id: uuid.NewString(), Kind: &homev1.Record_Trade{Trade: &homev1.Trade{
		TradedOn: on, Side: side, AccountId: h.account, Symbol: of.Symbol, Exchange: of.Exchange,
		SharesE8: proto.Int64(10 * e8), PriceE8: proto.Int64(20 * e8),
	}}})
}

func chartOn(day string, price float64) string {
	at, _ := time.Parse(time.DateOnly, day)
	return fmt.Sprintf(`{"chart":{"result":[{"meta":{"currency":"CAD","instrumentType":"ETF","longName":"A fund","gmtoffset":-18000},
		"timestamp":[%d],"indicators":{"quote":[{"close":[%v]}]}}]}}`, at.Add(15*time.Hour).Unix(), price)
}

func TestAsksOnlyForWhatIsMissing(t *testing.T) {
	const sell, buy = homev1.Side_SIDE_SELL, homev1.Side_SIDE_BUY
	yahoo := startYahoo(t, map[string]string{"XEQT.TO": chartOn("2026-06-30", 30), "SOLD.TO": chartOn("2026-03-02", 5)})
	records := openHousehold(t)
	records.trade(xeqt, "2026-06-01", buy)
	sold := store.Listing{Symbol: "SOLD", Exchange: "TSX"}
	records.trade(sold, "2026-02-02", buy)
	records.trade(sold, "2026-03-02", sell)
	records.trade(store.Listing{Symbol: "WRONG", Exchange: "TSX"}, "2026-02-02", buy)
	records.trade(store.Listing{Symbol: "LONDON", Exchange: "LSE"}, "2026-02-02", buy)
	keeper := NewKeeper(yahoo.Yahoo, records.Store)

	check := func(when string, wantNew bool, want ...string) {
		t.Helper()
		hasNew, err := keeper.update(t.Context())
		if asked := yahoo.takeAsked(); err != nil || hasNew != wantNew || !slices.Equal(asked, want) {
			t.Errorf("%s: got %v, %v after asking for %q", when, hasNew, err, asked)
		}
	}
	keeper.round = time.Now()
	check("at first", true, "SOLD.TO since 2026-02-02", "WRONG.TO since 2026-02-02", "XEQT.TO since 2026-06-01")
	check("in the same round", false)
	keeper.round = time.Now()
	check("in the next round", false, "XEQT.TO since 2026-06-20")
	records.trade(xeqt, "2026-05-04", buy)
	check("after an earlier trade", false, "XEQT.TO since 2026-05-04")
	check("and then again", false)
	records.trade(sold, "2026-04-01", buy)
	records.trade(sold, "2026-05-01", sell)
	check("after later trades in a share that isn't held", false, "SOLD.TO since 2026-02-20")
	keeper.round = time.Now()
	check("and only once, without prices up to them", false, "XEQT.TO since 2026-06-20")

	holdings, err := records.Holdings(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	for _, h := range holdings.GetHoldings() {
		if h.GetSymbol() == "XEQT" && (h.GetPriceE8() != 30*e8 || h.GetMarketPriceOn() != "2026-06-30" || h.GetName() != "A fund") {
			t.Errorf("got %v", h)
		}
	}
}

func TestAProblemWithOneShareLeavesTheOthers(t *testing.T) {
	prices := chartOn("2026-06-30", 30)
	yahoo := startYahoo(t, map[string]string{"AAA.TO": prices, "BBB.TO": "<html>", "CCC.TO": refused, "DDD.TO": prices})
	records := openHousehold(t)
	for _, symbol := range []string{"AAA", "BBB", "CCC", "DDD"} {
		records.trade(store.Listing{Symbol: symbol, Exchange: "TSX"}, "2026-06-01", homev1.Side_SIDE_BUY)
	}
	keeper := NewKeeper(yahoo.Yahoo, records.Store)
	keeper.round = time.Now()
	if hasNew, err := keeper.update(t.Context()); !hasNew || err != nil || len(yahoo.takeAsked()) != 4 {
		t.Errorf("got %v, %v", hasNew, err)
	}
	if _, err := keeper.update(t.Context()); err != nil || len(yahoo.takeAsked()) != 0 {
		t.Errorf("asked again in the same round, or got %v", err)
	}
}

func TestGivesUpWhileYahooIsDown(t *testing.T) {
	yahoo := startYahoo(t, map[string]string{})
	records := openHousehold(t)
	for _, symbol := range []string{"AAA", "BBB", "CCC", "DDD"} {
		yahoo.answers[symbol+".TO"] = "<html>"
		records.trade(store.Listing{Symbol: symbol, Exchange: "TSX"}, "2026-06-01", homev1.Side_SIDE_BUY)
	}
	keeper := NewKeeper(yahoo.Yahoo, records.Store)
	keeper.round = time.Now()
	if _, err := keeper.update(t.Context()); !errors.Is(err, ErrUnavailable) || len(yahoo.takeAsked()) != mostFailures {
		t.Errorf("got %v", err)
	}
	yahoo.answers["DDD.TO"] = chartOn("2026-06-30", 30)
	hasNew, err := keeper.update(t.Context())
	if asked := yahoo.takeAsked(); !hasNew || !errors.Is(err, ErrUnavailable) || !strings.HasPrefix(asked[0], "DDD.TO") {
		t.Errorf("got %v, %v after asking for %q", hasNew, err, asked)
	}
}

func TestStopsWhenAsked(t *testing.T) {
	records := openHousehold(t)
	synctest.Test(t, func(t *testing.T) {
		ctx, stop := context.WithCancel(t.Context())
		done := make(chan struct{})
		go func() {
			defer close(done)
			NewKeeper(NewYahoo("bad address"), records.Store).Run(ctx, func() { t.Error("nothing changed") })
		}()
		synctest.Wait()
		stop()
		<-done
	})
}

// This one asks Yahoo Finance itself. Set MONEYMAP_TEST_YAHOO=1 to run it.
func TestRealYahoo(t *testing.T) {
	if os.Getenv("MONEYMAP_TEST_YAHOO") == "" {
		t.Skip("MONEYMAP_TEST_YAHOO isn't set")
	}
	yahoo := NewYahoo(YahooFinance)
	security, closes, err := yahoo.Closes(t.Context(), store.Listing{Symbol: "NVDA", Exchange: "NASDAQ"}, time.Date(2024, 6, 3, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	t.Log(security, len(closes), closes[0], closes[len(closes)-1])
	if security.Currency != "USD" || closes[0] != (store.Close{On: "2024-06-03", E8: 1150 * e8}) {
		t.Errorf("got %v and %v", security, closes[0])
	}
	if age := time.Now().AddDate(0, 0, -7).Format(time.DateOnly); closes[len(closes)-1].On < age {
		t.Errorf("the last price is from %s", closes[len(closes)-1].On)
	}
	for text, want := range map[string]store.Listing{
		"T": {Symbol: "T", Exchange: "TSX"}, "telus": {Symbol: "T", Exchange: "TSX"}, "xeqt": xeqt,
		"RCI.B": {Symbol: "RCI.B", Exchange: "TSX"}, "BRK.B": {Symbol: "BRK.B", Exchange: "NYSE"},
	} {
		list, err := yahoo.Search(t.Context(), text)
		t.Log(text, list, err)
		if !slices.ContainsFunc(list, func(s store.Security) bool { return s.Listing == want }) {
			t.Errorf("%s: didn't find %v", text, want)
		}
	}
}
