package store

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	// Just under 2^53, because the history and the apps keep these as floating point numbers.
	maxE8     = 9_000_000_000_000_000
	maxSymbol = 20
)

var (
	investmentTypes = []string{"tfsa", "rrsp", "fhsa", "non_registered"}
	cashTypes       = []string{"chequing", "savings", "cash"}
)

func capitals(text string) string { return strings.ToUpper(strings.TrimSpace(text)) }

func (e *edit) trades() kind[db.Trade, *homev1.Trade] {
	return kind[db.Trade, *homev1.Trade]{
		name:    typeTrade,
		message: (*homev1.Record).GetTrade,
		record:  always(tradeRecord),
		row:     tradeRow,
		version: func(t *db.Trade) *int64 { return &t.Version },
		get:     e.q.GetTrade,
		insert: func(ctx context.Context, t db.Trade) error {
			return e.q.InsertTrade(ctx, db.InsertTradeParams(t))
		},
		update: func(ctx context.Context, t db.Trade) error {
			return e.q.UpdateTrade(ctx, db.UpdateTradeParams{
				TradedOn: t.TradedOn, Side: t.Side, AccountID: t.AccountID, Symbol: t.Symbol, Exchange: t.Exchange,
				SharesE8: t.SharesE8, PriceE8: t.PriceE8, FeeCents: t.FeeCents, Description: t.Description, Version: t.Version, ID: t.ID,
			})
		},
		remove: func(ctx context.Context, t db.Trade) error { return e.q.DeleteTrade(ctx, t.ID) },
		check:  e.checkTrade,
		noted:  func(action string, _ db.Trade) { e.count(action, typeTrade) },
	}
}

func (e *edit) checkTrade(ctx context.Context, before, next *db.Trade, _ []string) ([]*homev1.Error, error) {
	invalid := homev1.Error_CODE_INVALID
	var found problems
	found.addDate(next.TradedOn, "traded_on")
	found.add(next.Side == "", homev1.Error_CODE_REQUIRED, "side")
	found.add(next.AccountID == "", homev1.Error_CODE_REQUIRED, "account_id")
	found.add(utf8.RuneCountInString(next.Symbol) > maxSymbol, invalid, "symbol")
	found.add(utf8.RuneCountInString(next.Exchange) > maxSymbol, invalid, "exchange")
	found.add(next.SharesE8 != nil && (*next.SharesE8 <= 0 || *next.SharesE8 > maxE8), invalid, "shares_e8")
	found.add(next.PriceE8 != nil && (*next.PriceE8 < 0 || *next.PriceE8 > maxE8), invalid, "price_e8")
	found.add(next.FeeCents < 0 || next.FeeCents > maxCents, invalid, "fee_cents")
	found.add(utf8.RuneCountInString(next.Description) > maxDescription, invalid, "description")
	if len(found) > 0 {
		return found, nil
	}
	if next.SharesE8 != nil && next.PriceE8 != nil && worth(*next.SharesE8, *next.PriceE8) > maxCents {
		return problem(invalid, "price_e8"), nil
	}

	var was *string
	if before != nil {
		was = &before.AccountID
	}
	account, problems, err := e.usableAccount(ctx, typeTrade, next.ID, next.AccountID, "account_id", was)
	if len(problems) > 0 || err != nil {
		return problems, err
	}
	if !slices.Contains(investmentTypes, account.Type) {
		return problem(homev1.Error_CODE_NOT_INVESTMENT_ACCOUNT, "account_id"), nil
	}
	return nil, nil
}

func (e *edit) sharePrices() kind[db.SharePrice, *homev1.SharePrice] {
	return kind[db.SharePrice, *homev1.SharePrice]{
		name:    typeSharePrice,
		message: (*homev1.Record).GetSharePrice,
		record:  always(sharePriceRecord),
		row:     sharePriceRow,
		version: func(p *db.SharePrice) *int64 { return &p.Version },
		get:     e.q.GetSharePrice,
		insert: func(ctx context.Context, p db.SharePrice) error {
			return e.q.InsertSharePrice(ctx, db.InsertSharePriceParams(p))
		},
		update: func(ctx context.Context, p db.SharePrice) error {
			return e.q.UpdateSharePrice(ctx, db.UpdateSharePriceParams{PriceE8: p.PriceE8, Version: p.Version, ID: p.ID})
		},
		remove: func(ctx context.Context, p db.SharePrice) error { return e.q.DeleteSharePrice(ctx, p.ID) },
		check:  e.checkSharePrice,
		noted:  func(action string, _ db.SharePrice) { e.count(action, typeSharePrice) },
	}
}

func (e *edit) checkSharePrice(ctx context.Context, before, next *db.SharePrice, _ []string) ([]*homev1.Error, error) {
	var found problems
	found.add(next.PriceE8 <= 0 || next.PriceE8 > maxE8, homev1.Error_CODE_INVALID, "price_e8")
	if before != nil {
		readOnly := homev1.Error_CODE_READ_ONLY
		found.add(next.Symbol != before.Symbol, readOnly, "symbol")
		found.add(next.Exchange != before.Exchange, readOnly, "exchange")
		found.add(next.Currency != before.Currency, readOnly, "currency")
		found.add(next.PricedOn != before.PricedOn, readOnly, "priced_on")
		return found, nil
	}
	found.add(next.Symbol == "", homev1.Error_CODE_REQUIRED, "symbol")
	found.add(utf8.RuneCountInString(next.Symbol) > maxSymbol, homev1.Error_CODE_INVALID, "symbol")
	found.add(utf8.RuneCountInString(next.Exchange) > maxSymbol, homev1.Error_CODE_INVALID, "exchange")
	found.add(next.Currency == "", homev1.Error_CODE_REQUIRED, "currency")
	found.addPastDate(next.PricedOn, e.today, "priced_on")
	if len(found) > 0 {
		return found, nil
	}
	same, err := e.q.GetSharePriceOn(ctx, db.GetSharePriceOnParams{
		Symbol: next.Symbol, Exchange: next.Exchange, Currency: next.Currency, PricedOn: next.PricedOn,
	})
	return alreadyThere(same.ID, "priced_on", err)
}

// alreadyThere takes the answer to looking for another record with the same key.
func alreadyThere(id, field string, err error) ([]*homev1.Error, error) {
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return []*homev1.Error{{Code: homev1.Error_CODE_INVALID, Field: field, RelatedId: id}}, nil
}
