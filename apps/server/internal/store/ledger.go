package store

import (
	"context"
	"database/sql"
	"slices"
	"sort"
	"strings"
	"sync"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// ledger is every record that the reports are worked out from. Reports share one, so nothing may change it.
type ledger struct {
	home  string // the household's currency
	today string

	accounts     []db.Account
	accountByID  map[string]db.Account
	transactions []db.Transaction
	links        []db.Reimbursement
	transfers    []db.Transfer
	trades       []db.Trade
	assets       []db.Asset
	assetValues  map[string][]db.AssetValue // by asset id, oldest first
	roomEntries  []db.RoomEntry             // oldest first
	rates        rates
	market       *market

	quotes   map[share][]quote
	holdings map[string][]*holding // by account id, those sold off included
	flows    map[string][]flow     // by account id, oldest first
	eves     map[string]movement   // by account id, up to the day before its start date
	// Transfers that aren't in flows on the side they arrived, because there's no exchange rate.
	unconverted []db.Transfer

	// Each is worked out when it's first asked for, and then shared, so callers must not change the answers.
	balancesReport func() *homev1.GetBalancesResponse
	netWorthReport func() *homev1.GetNetWorthResponse
	monthsReport   func() *homev1.GetNetWorthResponse
	holdingsReport func() *homev1.GetHoldingsResponse
	roomReport     func() *homev1.GetContributionRoomResponse
	netReport      func() *homev1.GetIncomeExpensesResponse
	cashflowReport func() *homev1.GetIncomeExpensesResponse
}

// flow is money going into an account or, below zero, out of it. On cards and loans, out means that more is owed.
type flow struct {
	on    string
	cents int64
	total int64 // of this and every earlier flow
}

// movement is what has changed an account's balance up to the end of a day, counted from its first record.
type movement struct {
	cents  int64 // growth included
	growth int64 // what share prices added
}

type ledgerKey struct {
	seq       int64
	today     string
	downloads int64
}

// ledgerCache keeps the last ledger until a record, an exchange rate, a downloaded price or the day changes, because every
// app asks for its reports again after each edit.
type ledgerCache struct {
	mu        sync.Mutex
	key       ledgerKey
	ledger    *ledger
	market    *market // nil once exchange rates or downloaded prices have changed
	downloads int64   // goes up when they change
}

func (s *Store) ledger(ctx context.Context, m member.Member) (*ledger, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	cache := &s.ledgers
	cache.mu.Lock()
	defer cache.mu.Unlock()
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		household, err := q.GetHousehold(ctx)
		if err != nil {
			return err
		}
		today, err := s.today(household)
		if err != nil {
			return err
		}
		key := ledgerKey{seq: household.LastSeq, today: today, downloads: cache.downloads}
		if cache.ledger != nil && cache.key == key {
			return nil
		}
		loaded, err := loadLedger(ctx, q, household.Currency, today, cache.market)
		if err != nil {
			return err
		}
		cache.key, cache.ledger, cache.market = key, loaded, loaded.market
		return nil
	})
	if err != nil {
		return nil, err
	}
	return cache.ledger, nil
}

// loadLedger also loads the market, unless it's given one.
func loadLedger(ctx context.Context, q *db.Queries, home, today string, m *market) (*ledger, error) {
	l := &ledger{home: home, today: today, accountByID: map[string]db.Account{}, assetValues: map[string][]db.AssetValue{}}
	var prices []db.SharePrice
	var values []db.AssetValue
	var rateRows []db.FxRate
	for _, load := range []func() error{
		func() (err error) { l.accounts, err = q.ListAccounts(ctx); return err },
		func() (err error) { l.transactions, err = q.ListTransactions(ctx); return err },
		func() (err error) { l.links, err = q.ListReimbursements(ctx); return err },
		func() (err error) { l.transfers, err = q.ListTransfers(ctx); return err },
		func() (err error) { l.trades, err = q.ListTrades(ctx); return err },
		func() (err error) { l.assets, err = q.ListAssets(ctx); return err },
		func() (err error) { l.roomEntries, err = q.ListRoomEntries(ctx); return err },
		func() (err error) { prices, err = q.ListSharePrices(ctx); return err },
		func() (err error) { values, err = q.ListAssetValues(ctx); return err },
		func() (err error) { rateRows, err = q.ListRates(ctx); return err },
	} {
		if err := load(); err != nil {
			return nil, err
		}
	}
	for _, account := range l.accounts {
		l.accountByID[account.ID] = account
	}
	for _, value := range values {
		l.assetValues[value.AssetID] = append(l.assetValues[value.AssetID], value)
	}
	l.trades = inOrder(l.accountByID, l.trades)
	l.rates = newRates(rateRows)
	if m == nil {
		var err error
		if m, err = loadMarket(ctx, q, l.rates); err != nil {
			return nil, err
		}
	}
	l.market = m
	l.quotes = quotesOf(l.accountByID, l.trades, prices, m, today)
	l.holdings = holdingsOf(l.accountByID, l.trades, l.quotes)
	l.flows = l.flowsOf()
	l.eves = map[string]movement{}
	for _, account := range l.accounts {
		l.eves[account.ID] = l.movedBy(account.ID, dayBefore(account.StartOn))
	}
	l.balancesReport = sync.OnceValue(l.balances)
	l.netWorthReport = sync.OnceValue(func() *homev1.GetNetWorthResponse { return l.netWorth(true) })
	l.monthsReport = sync.OnceValue(func() *homev1.GetNetWorthResponse { return l.netWorth(false) })
	l.holdingsReport = sync.OnceValue(l.held)
	l.roomReport = sync.OnceValue(l.contributionRoom)
	l.netReport = sync.OnceValue(l.net)
	l.cashflowReport = sync.OnceValue(l.cashflow)
	return l, nil
}

func (l *ledger) flowsOf() map[string][]flow {
	flows := map[string][]flow{}
	add := func(accountID *string, on string, cents int64) {
		if accountID != nil {
			flows[*accountID] = append(flows[*accountID], flow{on: on, cents: cents})
		}
	}
	for _, t := range l.transactions {
		if t.AmountCents == nil {
			continue
		}
		cents := *t.AmountCents
		if t.Type == "expense" {
			cents = -cents
		}
		add(&t.AccountID, t.HappenedOn, cents)
	}
	for _, t := range l.transfers {
		if t.SentCents != nil {
			add(t.FromAccountID, t.SentOn, -*t.SentCents)
		}
		if received, ok := l.received(t); ok {
			add(t.ToAccountID, t.ReceivedOn, received)
		} else if t.SentCents != nil {
			l.unconverted = append(l.unconverted, t)
		}
	}
	for _, t := range l.trades {
		if t.FeeCents != 0 && isComplete(t) {
			add(&t.AccountID, t.TradedOn, -t.FeeCents)
		}
	}
	for _, list := range flows {
		slices.SortStableFunc(list, func(a, b flow) int { return strings.Compare(a.on, b.on) })
		var total int64
		for i := range list {
			total += list[i].cents
			list[i].total = total
		}
	}
	return flows
}

// received is what arrived in the to account, in its currency.
func (l *ledger) received(t db.Transfer) (int64, bool) {
	if t.ReceivedCents != nil {
		return *t.ReceivedCents, true
	}
	if t.SentCents == nil {
		return 0, false
	}
	if t.FromAccountID == nil || t.ToAccountID == nil {
		return *t.SentCents, true
	}
	return l.rates.convert(*t.SentCents, l.accountByID[*t.FromAccountID].Currency, l.accountByID[*t.ToAccountID].Currency, t.ReceivedOn)
}

// unrated is the currency that a transfer needs an exchange rate for: the side that isn't in Canadian dollars.
func (l *ledger) unrated(t db.Transfer) string {
	from, to := l.sides(t)
	if from.Currency == "CAD" {
		return to.Currency
	}
	return from.Currency
}

func (l *ledger) movedBy(accountID, on string) movement {
	var moved movement
	for _, h := range l.holdings[accountID] {
		moved.growth += h.growthBy(on)
	}
	moved.cents = moved.growth
	flows := l.flows[accountID]
	if later := sort.Search(len(flows), func(i int) bool { return flows[i].on > on }); later > 0 {
		moved.cents += flows[later-1].total
	}
	return moved
}

// balanceOn is what an account has at the end of a day. On cards and loans, it's what's owed. The start balance is what the
// household last checked, not when the account was opened, so for earlier days it's worked out backwards from there.
func (l *ledger) balanceOn(account db.Account, on string) (balance, growth int64) {
	eve, moved := l.eves[account.ID], l.movedBy(account.ID, on)
	change := moved.cents - eve.cents
	if isOwed(account.Type) {
		change = -change
	}
	return account.StartBalanceCents + change, moved.growth - eve.growth
}

// isBetween says whether a day is one that balanceOn counts to get from the start balance to the end of another day.
func isBetween(day, startOn, on string) bool {
	if on < startOn {
		return on < day && day < startOn
	}
	return startOn <= day && day <= on
}

// totalsOn adds up the accounts that are active and the assets that are owned at the end of a day, in the household's
// currency. leftOut has the currencies that it can't convert.
func (l *ledger) totalsOn(on string) (totals *homev1.Totals, leftOut []string) {
	totals = &homev1.Totals{}
	for _, account := range l.accounts {
		if account.DisabledOn != nil && *account.DisabledOn <= on {
			continue
		}
		for _, t := range l.unconverted {
			if *t.ToAccountID == account.ID && isBetween(t.ReceivedOn, account.StartOn, on) {
				leftOut = append(leftOut, l.unrated(t))
			}
		}
		balance, _ := l.balanceOn(account, on)
		cents, ok := l.rates.convert(balance, account.Currency, l.home, on)
		switch {
		case !ok:
			leftOut = append(leftOut, account.Currency)
		case account.Type == creditCard:
			totals.CreditCardsCents += cents
		case isOwed(account.Type):
			totals.LoansCents += cents
		case slices.Contains(cashTypes, account.Type):
			totals.CashCents += cents
		default:
			totals.InvestmentsCents += cents
		}
	}
	totals.NetWorthCents = totals.CashCents + totals.InvestmentsCents - totals.CreditCardsCents - totals.LoansCents

	byType := map[string]int64{}
	for _, asset := range l.assets {
		if cents, isOwned := l.assetOn(asset, on); isOwned {
			byType[asset.Type] += cents
			totals.NetWorthCents += cents
		}
	}
	for _, name := range sortedKeys(byType) {
		totals.Assets = append(totals.Assets, &homev1.AssetTotal{Type: assetTypes[name], ValueCents: byType[name]})
	}
	slices.Sort(leftOut)
	return totals, slices.Compact(leftOut)
}

// assetOn is what an asset was worth at the end of a day. It isn't owned before the first day that anything is known of it.
// One with a price but no day at all counts on every day, so that totals include all that the Assets page shows.
func (l *ledger) assetOn(asset db.Asset, on string) (cents int64, isOwned bool) {
	if (asset.PurchasedOn != nil && on < *asset.PurchasedOn) || (asset.SoldOn != nil && on >= *asset.SoldOn) {
		return 0, false
	}
	values := l.assetValues[asset.ID]
	later := sort.Search(len(values), func(i int) bool { return values[i].ValuedOn > on })
	switch {
	case later > 0:
		return values[later-1].ValueCents, true
	case asset.PurchasePriceCents != nil && (asset.PurchasedOn != nil || len(values) == 0):
		return *asset.PurchasePriceCents, true
	case asset.PurchasedOn != nil && len(values) > 0:
		return values[0].ValueCents, true
	}
	return 0, asset.PurchasedOn != nil
}

func sortedKeys[V any](m map[string]V) []string {
	keys := make([]string, 0, len(m))
	for key := range m {
		keys = append(keys, key)
	}
	slices.Sort(keys)
	return keys
}

func currenciesNamed(names []string) []homev1.Currency {
	var list []homev1.Currency
	for _, name := range names {
		list = append(list, currencies[name])
	}
	return list
}
