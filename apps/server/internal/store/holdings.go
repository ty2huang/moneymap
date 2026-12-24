package store

import (
	"cmp"
	"slices"
	"sort"
	"strings"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const nonRegistered = "non_registered"

type share struct{ symbol, exchange, currency string }

// moment puts what happened to a share in order. Things in the same part of the same day are in the order they were added.
type moment struct {
	on   string
	part partOfDay
	id   string
}

type partOfDay int

const (
	// A split counts before the stock market opens, so every price of that day is for the shares after it.
	beforeOpening partOfDay = iota
	whileOpen
	// Downloaded and typed-in prices are for the end of the day. Downloaded ones have no id, so they come first.
	afterClosing
)

func (m moment) compare(other moment) int {
	if by := strings.Compare(m.on, other.on); by != 0 {
		return by
	}
	if by := cmp.Compare(m.part, other.part); by != 0 {
		return by
	}
	return strings.Compare(m.id, other.id)
}

type quote struct {
	at      moment
	priceE8 int64
	source  priceSource
}

type priceSource int

const (
	fromTrade priceSource = iota
	fromMarket
	typedIn
)

// step is a trade, and what a holding had after it.
type step struct {
	at moment
	// heldE8 also counts trades that don't have a price yet, and sales of shares that were never bought. sharesE8 is the
	// part whose cost is known, and the only part that adds to balances.
	heldE8, sharesE8 int64
	// For a split: prices from before it are multiplied by splitBy and divided by splitOver.
	splitBy, splitOver int64
	// What all trades up to here cost, less what they brought in.
	costCents int64
}

// holding is one share in one account.
type holding struct {
	share
	accountID    string
	canSellShort bool
	steps        []step
	splits       []step
	quotes       []quote // from every account that has traded it, oldest first
}

// isComplete is false while a trade is still being filled in. Until then it changes no balance, income or expense, but
// position does count its shares.
func isComplete(t db.Trade) bool { return t.Symbol != "" && t.SharesE8 != nil && t.PriceE8 != nil }

func changesShares(t db.Trade) bool { return t.Symbol != "" && t.SharesE8 != nil }

func isSplit(t db.Trade) bool { return changesShares(t) && t.PriceE8 != nil && *t.PriceE8 == 0 }

func canSellShort(account db.Account) bool { return account.Type == nonRegistered }

// inOrder sorts the trades of each day. Splits of shares that were held when the day began come first. Sales of more than was
// held, in accounts that can't sell short, come last, because a sale can be added before the purchase it needs.
// Trades have to be by day already, and those of a day in the order they were added.
func inOrder(accounts map[string]db.Account, trades []db.Trade) []db.Trade {
	type key struct {
		accountID string
		share     share
	}
	keyOf := func(t db.Trade) key { return key{t.AccountID, shareOf(accounts, t)} }
	heldE8 := map[key]int64{}
	sorted := make([]db.Trade, 0, len(trades))
	take := func(t db.Trade) {
		if changesShares(t) {
			heldE8[keyOf(t)] += signed(t.Side, *t.SharesE8)
		}
		sorted = append(sorted, t)
	}
	for len(trades) > 0 {
		day := trades
		if next := slices.IndexFunc(trades, func(t db.Trade) bool { return t.TradedOn != trades[0].TradedOn }); next > 0 {
			day = trades[:next]
		}
		trades = trades[len(day):]

		var splits, others, last []db.Trade
		for _, t := range day {
			if isSplit(t) && heldE8[keyOf(t)] != 0 {
				splits = append(splits, t)
			} else {
				others = append(others, t)
			}
		}
		for _, t := range splits {
			take(t)
		}
		for _, t := range others {
			isSale := changesShares(t) && t.Side == "sell" && !canSellShort(accounts[t.AccountID])
			if isSale && heldE8[keyOf(t)] < *t.SharesE8 {
				last = append(last, t)
			} else {
				take(t)
			}
		}
		for _, t := range last {
			take(t)
		}
	}
	return sorted
}

func shareOf(accounts map[string]db.Account, t db.Trade) share {
	return share{t.Symbol, t.Exchange, accounts[t.AccountID].Currency}
}

func signed(side string, n int64) int64 {
	if side == "sell" {
		return -n
	}
	return n
}

func quotesOf(accounts map[string]db.Account, trades []db.Trade, prices []db.SharePrice, m *market, today string) map[share][]quote {
	quotes := map[share][]quote{}
	for _, t := range trades {
		if t.TradedOn > today || t.Symbol == "" {
			continue
		}
		of := shareOf(accounts, t)
		// Even without a price here, it can have a downloaded one.
		list := quotes[of]
		if t.PriceE8 != nil && *t.PriceE8 > 0 {
			list = append(list, quote{at: moment{on: t.TradedOn, part: whileOpen, id: t.ID}, priceE8: *t.PriceE8})
		}
		quotes[of] = list
	}
	for _, p := range prices {
		of := share{p.Symbol, p.Exchange, p.Currency}
		at := moment{on: p.PricedOn, part: afterClosing, id: p.ID}
		quotes[of] = append(quotes[of], quote{at: at, priceE8: p.PriceE8, source: typedIn})
	}
	for of, list := range quotes {
		slices.SortFunc(list, func(a, b quote) int { return a.at.compare(b.at) })
		quotes[of] = merged(upTo(m.quotesOf(of), today), list)
	}
	return quotes
}

func holdingsOf(accounts map[string]db.Account, trades []db.Trade, quotes map[share][]quote) map[string][]*holding {
	type key struct {
		accountID string
		share     share
	}
	found := map[key]*holding{}
	byAccount := map[string][]*holding{}
	for _, t := range trades {
		if !changesShares(t) {
			continue
		}
		of := shareOf(accounts, t)
		h := found[key{t.AccountID, of}]
		if h == nil {
			h = &holding{
				share: of, accountID: t.AccountID, canSellShort: canSellShort(accounts[t.AccountID]), quotes: quotes[of],
			}
			found[key{t.AccountID, of}] = h
			byAccount[t.AccountID] = append(byAccount[t.AccountID], h)
		}
		h.add(t)
	}
	return byAccount
}

// add takes trades in the order of inOrder.
func (h *holding) add(t db.Trade) {
	var last step
	if len(h.steps) > 0 {
		last = h.steps[len(h.steps)-1]
	}
	change := signed(t.Side, *t.SharesE8)
	next := step{
		at:     moment{on: t.TradedOn, part: whileOpen, id: t.ID},
		heldE8: last.heldE8 + change, sharesE8: last.sharesE8, costCents: last.costCents,
	}
	switch {
	case t.PriceE8 == nil:
	case *t.PriceE8 == 0 && last.heldE8 != 0 && next.heldE8 != 0 && (last.heldE8 < 0) == (next.heldE8 < 0):
		if last.at.on < t.TradedOn || last.at.part == beforeOpening {
			next.at.part = beforeOpening
		}
		next.splitBy, next.splitOver = abs(last.heldE8), abs(next.heldE8)
		next.sharesE8 = scaled(last.sharesE8, next.splitOver, next.splitBy)
		h.splits = append(h.splits, next)
	default:
		counted := h.counted(last, change)
		next.sharesE8 += counted
		next.costCents += worth(counted, *t.PriceE8)
	}
	h.steps = append(h.steps, next)
}

// counted is how much of a trade with a price changes the shares whose cost is known. It closes those first, then the others.
// Without their cost, closing the others changes nothing.
func (h *holding) counted(before step, change int64) int64 {
	if change < 0 && !h.canSellShort {
		// Selling more than there is means that a purchase is missing.
		return max(change, -max(before.sharesE8, 0))
	}
	size, sign := abs(change), int64(1)
	if change < 0 {
		sign = -1
	}
	closed := min(size, max(-sign*before.sharesE8, 0))
	others := min(size-closed, max(-sign*(before.heldE8-before.sharesE8), 0))
	return sign * (size - others)
}

// stepOn is how things stood at the end of a day.
func (h *holding) stepOn(on string) step {
	later := sort.Search(len(h.steps), func(i int) bool { return h.steps[i].at.on > on })
	if later == 0 {
		return step{}
	}
	return h.steps[later-1]
}

// rescaled turns a price from one moment into what it would be for the shares at the end of a day, given the splits
// between the two.
func (h *holding) rescaled(q quote, on string) int64 {
	price := q.priceE8
	for _, s := range h.splits {
		wasBeforeSplit, isBeforeSplit := q.at.compare(s.at) < 0, on < s.at.on
		if wasBeforeSplit && !isBeforeSplit {
			price = scaled(price, s.splitBy, s.splitOver)
		} else if !wasBeforeSplit && isBeforeSplit {
			price = scaled(price, s.splitOver, s.splitBy)
		}
	}
	return price
}

// priceOn is on a straight line between the last known price by the end of a day and the next one. Before the first, it's
// the first.
func (h *holding) priceOn(on string) (int64, bool) {
	if len(h.quotes) == 0 {
		return 0, false
	}
	next := sort.Search(len(h.quotes), func(i int) bool { return h.quotes[i].at.on > on })
	if next == 0 {
		return h.rescaled(h.quotes[0], on), true
	}
	before := h.quotes[next-1]
	price := h.rescaled(before, on)
	if next == len(h.quotes) {
		return price, true
	}
	after := h.quotes[next]
	rise := h.rescaled(after, on) - price
	return price + scaled(rise, daysBetween(before.at.on, on), daysBetween(before.at.on, after.at.on)), true
}

func (h *holding) valueOn(on string) int64 {
	price, _ := h.priceOn(on)
	return worth(h.stepOn(on).sharesE8, price)
}

// growth is what prices have added since the start of a day, up to the end of another.
func (h *holding) growth(from, to string) int64 {
	if to < from {
		return 0
	}
	eve := dayBefore(from)
	return h.valueOn(to) - h.valueOn(eve) - (h.stepOn(to).costCents - h.stepOn(eve).costCents)
}

// held has what's held now.
func (l *ledger) held() *homev1.GetHoldingsResponse {
	type key struct {
		accountID string
		share     share
	}
	positions := map[key]*position{}
	var order []key
	for _, t := range l.trades {
		if !changesShares(t) || t.TradedOn > l.today {
			continue
		}
		k := key{t.AccountID, shareOf(l.accountByID, t)}
		if positions[k] == nil {
			positions[k] = &position{}
			order = append(order, k)
		}
		positions[k].add(t)
	}

	answer := &homev1.GetHoldingsResponse{}
	for _, k := range order {
		p := positions[k]
		if p.sharesE8 == 0 {
			continue
		}
		account := l.accountByID[k.accountID]
		row := &homev1.Holding{
			AccountId: k.accountID, Symbol: k.share.symbol, Exchange: k.share.exchange, Name: l.market.nameOf(k.share), SharesE8: p.sharesE8,
			MissingTrades: p.sharesE8 < 0 && !canSellShort(account),
		}
		answer.Holdings = append(answer.Holdings, row)
		if !p.isCostUnknown {
			row.AveragePriceE8 = proto.Int64(p.averageE8())
		}
		held := l.holdingOf(k.accountID, k.share)
		price, ok := held.priceOn(l.today)
		if !ok {
			continue
		}
		row.PriceE8 = &price
		from := held.quoteOn(l.today)
		switch from.source {
		case fromMarket:
			row.MarketPriceOn, row.MarketPriceE8 = &from.at.on, &from.priceE8
		case typedIn:
			row.PricedOn = &from.at.on
		case fromTrade:
			row.PriceFromTradeOn = &from.at.on
		}
		if row.MissingTrades {
			continue
		}
		row.ValueCents = proto.Int64(worth(p.sharesE8, price))
		if home, ok := l.rates.convert(row.GetValueCents(), account.Currency, l.home, l.today); ok {
			row.ValueHomeCents = &home
		}
		if p.isCostUnknown {
			continue
		}
		row.GainCents = proto.Int64(row.GetValueCents() - p.costCents)
		if home, ok := l.rates.convert(row.GetGainCents(), account.Currency, l.home, l.today); ok {
			row.GainHomeCents = &home
		}
	}
	return answer
}

func (l *ledger) holdingOf(accountID string, of share) *holding {
	list := l.holdings[accountID]
	return list[slices.IndexFunc(list, func(h *holding) bool { return h.share == of })]
}

// quoteOn is the last one by the end of a day or, if there's none, the first.
func (h *holding) quoteOn(on string) quote {
	next := sort.Search(len(h.quotes), func(i int) bool { return h.quotes[i].at.on > on })
	return h.quotes[max(next-1, 0)]
}

// position is what's held of a share, and what those shares cost on average.
type position struct {
	sharesE8      int64
	costCents     int64 // of the shares held now; below zero for shares sold short
	isCostUnknown bool
}

func (p *position) add(t db.Trade) {
	change := signed(t.Side, *t.SharesE8)
	if t.PriceE8 == nil {
		p.isCostUnknown = true
		p.sharesE8 += change
	} else if isSplit := *t.PriceE8 == 0; isSplit {
		p.sharesE8 += change
	} else {
		isClosing := p.sharesE8 != 0 && (p.sharesE8 > 0) != (change > 0)
		if isClosing {
			closed := min(abs(change), abs(p.sharesE8))
			p.costCents -= scaled(p.costCents, closed, abs(p.sharesE8))
			opened := abs(change) - closed
			p.costCents += signed(t.Side, worth(opened, *t.PriceE8))
		} else {
			p.costCents += worth(change, *t.PriceE8)
		}
		p.sharesE8 += change
	}
	if p.sharesE8 == 0 {
		*p = position{}
	}
}

func (p *position) averageE8() int64 { return scaled(abs(p.costCents), e8*e8/100, abs(p.sharesE8)) }

func abs(n int64) int64 { return max(n, -n) }
