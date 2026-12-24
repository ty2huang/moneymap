package store

import (
	"context"
	"database/sql"
	"slices"
	"sort"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// Listing is a share where it's listed, both in capitals. The same symbol can be another company on another exchange.
type Listing struct{ Symbol, Exchange string }

type Security struct {
	Listing
	Name     string
	Currency string // what it's traded in, or "" if that isn't known
}

// Close is what one share was worth at the end of a day, in the security's currency and before any later split. For
// today it's the latest price.
type Close struct {
	On string
	E8 int64
}

// TradedListing says which prices are needed and which are there. Days are "" if there are none.
type TradedListing struct {
	Listing
	FirstOn, LastOn string // trades
	IsHeld          bool
	PricedFrom      string
	PricedTo        string
}

// TradedListings leaves out trades dated ahead and shares whose exchange isn't known.
func (s *Store) TradedListings(ctx context.Context) ([]TradedListing, error) {
	var trades []db.Trade
	var priced []db.ListPricedDaysRow
	var today string
	err := s.inTx(ctx, func(tx *sql.Tx) (err error) {
		q := db.New(tx)
		household, err := q.GetHousehold(ctx)
		if err != nil {
			return err
		}
		if today, err = s.today(household); err != nil {
			return err
		}
		if trades, err = q.ListTrades(ctx); err != nil {
			return err
		}
		priced, err = q.ListPricedDays(ctx)
		return err
	})
	if err != nil {
		return nil, err
	}

	type position struct {
		listing   Listing
		accountID string
	}
	found := map[Listing]*TradedListing{}
	sharesE8 := map[position]int64{}
	for _, t := range trades {
		if t.Symbol == "" || t.Exchange == "" || t.TradedOn > today {
			continue
		}
		listing := Listing{t.Symbol, t.Exchange}
		traded := found[listing]
		if traded == nil {
			traded = &TradedListing{Listing: listing, FirstOn: t.TradedOn, LastOn: t.TradedOn}
			found[listing] = traded
		}
		traded.FirstOn, traded.LastOn = min(traded.FirstOn, t.TradedOn), max(traded.LastOn, t.TradedOn)
		if changesShares(t) {
			sharesE8[position{listing, t.AccountID}] += signed(t.Side, *t.SharesE8)
		}
	}
	for of, held := range sharesE8 {
		if held != 0 {
			found[of.listing].IsHeld = true
		}
	}
	for _, days := range priced {
		if traded := found[Listing{days.Symbol, days.Exchange}]; traded != nil {
			traded.PricedFrom, traded.PricedTo = days.FirstOn, days.LastOn
		}
	}
	list := make([]TradedListing, 0, len(found))
	for _, traded := range found {
		list = append(list, *traded)
	}
	slices.SortFunc(list, func(a, b TradedListing) int { return compareListings(a.Listing, b.Listing) })
	return list, nil
}

func compareListings(a, b Listing) int {
	if by := strings.Compare(a.Symbol, b.Symbol); by != 0 {
		return by
	}
	return strings.Compare(a.Exchange, b.Exchange)
}

// SaveCloses replaces any prices for the same days, and says whether anything was new.
func (s *Store) SaveCloses(ctx context.Context, security Security, closes []Close) (changed bool, err error) {
	cache := &s.ledgers
	cache.mu.Lock()
	defer cache.mu.Unlock()
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		rows, err := q.PutSecurity(ctx, db.PutSecurityParams{
			Symbol: security.Symbol, Exchange: security.Exchange, Name: security.Name, Currency: security.Currency,
		})
		if err != nil {
			return err
		}
		for _, c := range closes {
			added, err := q.PutPrice(ctx, db.PutPriceParams{
				Symbol: security.Symbol, Exchange: security.Exchange, PricedOn: c.On, CloseE8: c.E8,
			})
			if err != nil {
				return err
			}
			rows += added
		}
		changed = rows > 0
		return nil
	})
	if err != nil {
		return false, err
	}
	if changed {
		cache.downloads++
		cache.market = nil
	}
	return changed, nil
}

// Securities has every share that prices were ever downloaded for.
func (s *Store) Securities(ctx context.Context, m member.Member) ([]*homev1.Security, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	rows, err := db.New(s.sql).ListSecurities(ctx)
	if err != nil {
		return nil, err
	}
	list := make([]*homev1.Security, 0, len(rows))
	for _, row := range rows {
		list = append(list, &homev1.Security{
			Symbol: row.Symbol, Exchange: row.Exchange, Name: row.Name, Currency: currencies[row.Currency],
		})
	}
	return list, nil
}

// market is what was downloaded about shares. It's kept from one ledger to the next, because reading years of prices
// again after each edit would be slow.
type market struct {
	rates      rates
	securities map[Listing]db.Security
	closes     map[Listing][]db.Price // oldest first
	quotes     map[share][]quote
}

func loadMarket(ctx context.Context, q *db.Queries, rates rates) (*market, error) {
	securities, err := q.ListSecurities(ctx)
	if err != nil {
		return nil, err
	}
	prices, err := q.ListPrices(ctx)
	if err != nil {
		return nil, err
	}
	m := &market{
		rates: rates, securities: make(map[Listing]db.Security, len(securities)),
		closes: map[Listing][]db.Price{}, quotes: map[share][]quote{},
	}
	for _, row := range securities {
		m.securities[Listing{row.Symbol, row.Exchange}] = row
	}
	for _, p := range prices {
		of := Listing{p.Symbol, p.Exchange}
		m.closes[of] = append(m.closes[of], p)
	}
	return m, nil
}

func (m *market) nameOf(of share) string { return m.securities[Listing{of.symbol, of.exchange}].Name }

// quotesOf is in the currency that the share is held in, which can be another than it's traded in. Days without an
// exchange rate are left out.
func (m *market) quotesOf(of share) []quote {
	if known, ok := m.quotes[of]; ok {
		return known
	}
	listing := Listing{of.symbol, of.exchange}
	from := m.securities[listing].Currency
	var list []quote
	for _, p := range m.closes[listing] {
		if price, ok := m.rates.convert(p.CloseE8, from, of.currency, p.PricedOn); ok && price > 0 {
			list = append(list, quote{at: moment{on: p.PricedOn, part: afterClosing}, priceE8: price, source: fromMarket})
		}
	}
	m.quotes[of] = list
	return list
}

// upTo leaves out what's after a day. Quotes have to be oldest first.
func upTo(quotes []quote, on string) []quote {
	return quotes[:sort.Search(len(quotes), func(i int) bool { return quotes[i].at.on > on })]
}

// merged joins two lists that are oldest first into one.
func merged(a, b []quote) []quote {
	if len(a) == 0 {
		return b
	}
	list := make([]quote, 0, len(a)+len(b))
	for len(a) > 0 && len(b) > 0 {
		if a[0].at.compare(b[0].at) <= 0 {
			list, a = append(list, a[0]), a[1:]
		} else {
			list, b = append(list, b[0]), b[1:]
		}
	}
	return append(append(list, a...), b...)
}
