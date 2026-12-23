package store

import (
	"slices"
	"sort"
	"strings"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const nonRegistered = "non_registered"

type share struct{ symbol, exchange, currency string }

// moment puts what happened to a share in order. Trades on the same day are in the order they were added, and a typed-in
// price comes after them, because it's for the end of the day.
type moment struct {
	on   string
	id   string
	last bool
}

func (m moment) compare(other moment) int {
	if by := strings.Compare(m.on, other.on); by != 0 {
		return by
	}
	if m.last != other.last {
		if m.last {
			return 1
		}
		return -1
	}
	return strings.Compare(m.id, other.id)
}

type quote struct {
	at      moment
	priceE8 int64
	isTyped bool
}

// step is a trade, or several, and what a holding had after it.
type step struct {
	at       moment
	sharesE8 int64
	// For a split: prices from before it are multiplied by splitBy and divided by splitOver.
	splitBy, splitOver int64
	// What all trades up to here cost, less what they brought in.
	costCents int64
}

// holding is one share in one account, from its trades that have both shares and a price.
type holding struct {
	share
	accountID string
	steps     []step
	splits    []step
	quotes    []quote // from every account that has traded it, oldest first
}

// isComplete is false while a trade is still being filled in. Until then it changes no balance, income or expense, but
// position does count its shares.
func isComplete(t db.Trade) bool { return t.Symbol != "" && t.SharesE8 != nil && t.PriceE8 != nil }

func shareOf(accounts map[string]db.Account, t db.Trade) share {
	return share{t.Symbol, t.Exchange, accounts[t.AccountID].Currency}
}

func signed(side string, n int64) int64 {
	if side == "sell" {
		return -n
	}
	return n
}

func quotesOf(accounts map[string]db.Account, trades []db.Trade, prices []db.SharePrice, today string) map[share][]quote {
	quotes := map[share][]quote{}
	for _, t := range trades {
		if t.TradedOn <= today && t.Symbol != "" && t.PriceE8 != nil && *t.PriceE8 > 0 {
			of := shareOf(accounts, t)
			quotes[of] = append(quotes[of], quote{at: moment{on: t.TradedOn, id: t.ID}, priceE8: *t.PriceE8})
		}
	}
	for _, p := range prices {
		of := share{p.Symbol, p.Exchange, p.Currency}
		at := moment{on: p.PricedOn, id: p.ID, last: true}
		quotes[of] = append(quotes[of], quote{at: at, priceE8: p.PriceE8, isTyped: true})
	}
	for _, list := range quotes {
		slices.SortFunc(list, func(a, b quote) int { return a.at.compare(b.at) })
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
		if !isComplete(t) {
			continue
		}
		of := shareOf(accounts, t)
		h := found[key{t.AccountID, of}]
		if h == nil {
			h = &holding{share: of, accountID: t.AccountID, quotes: quotes[of]}
			found[key{t.AccountID, of}] = h
			byAccount[t.AccountID] = append(byAccount[t.AccountID], h)
		}
		h.add(t)
	}
	return byAccount
}

func (h *holding) add(t db.Trade) {
	var last step
	if len(h.steps) > 0 {
		last = h.steps[len(h.steps)-1]
	}
	next := step{
		at:       moment{on: t.TradedOn, id: t.ID},
		sharesE8: last.sharesE8 + signed(t.Side, *t.SharesE8), costCents: last.costCents,
	}
	if *t.PriceE8 > 0 {
		next.costCents += signed(t.Side, worth(*t.SharesE8, *t.PriceE8))
	} else if isShort := last.sharesE8 < 0; last.sharesE8 != 0 && next.sharesE8 != 0 && isShort == (next.sharesE8 < 0) {
		next.splitBy, next.splitOver = abs(last.sharesE8), abs(next.sharesE8)
		h.splits = append(h.splits, next)
	}
	h.steps = append(h.steps, next)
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
		if t.Symbol == "" || t.SharesE8 == nil || t.TradedOn > l.today {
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
			AccountId: k.accountID, Symbol: k.share.symbol, Exchange: k.share.exchange, SharesE8: p.sharesE8,
			MissingTrades: p.sharesE8 < 0 && account.Type != nonRegistered,
		}
		answer.Holdings = append(answer.Holdings, row)
		if !p.isCostUnknown {
			row.AveragePriceE8 = proto.Int64(p.averageE8())
		}
		held := l.holdingOf(k.accountID, k.share)
		if held == nil {
			held = &holding{share: k.share, quotes: l.quotes[k.share]}
		}
		price, ok := held.priceOn(l.today)
		if !ok {
			continue
		}
		row.PriceE8, row.ValueCents = &price, proto.Int64(worth(p.sharesE8, price))
		from := held.quoteOn(l.today)
		if from.isTyped {
			row.PricedOn = &from.at.on
		} else {
			row.PriceFromTradeOn = &from.at.on
		}
		if home, ok := l.rates.convert(row.GetValueCents(), account.Currency, l.home, l.today); ok {
			row.ValueHomeCents = &home
		}
		if p.isCostUnknown || row.MissingTrades {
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
	for _, h := range l.holdings[accountID] {
		if h.share == of {
			return h
		}
	}
	return nil
}

// quoteOn is the last one by the end of a day or, if there's none, the first.
func (h *holding) quoteOn(on string) quote {
	next := sort.Search(len(h.quotes), func(i int) bool { return h.quotes[i].at.on > on })
	return h.quotes[max(next-1, 0)]
}

// position is what's held of a share, and what those shares cost on average. Unlike holding, it counts trades without a
// price.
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
