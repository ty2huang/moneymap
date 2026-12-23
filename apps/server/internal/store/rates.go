package store

import (
	"context"
	"database/sql"
	"errors"
	"sort"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
)

// Rate is what one unit of a currency was worth in Canadian dollars on a day.
type Rate struct {
	Currency string
	On       string
	CADE8    int64
}

// rates are by currency, oldest first.
type rates map[string][]db.FxRate

func newRates(rows []db.FxRate) rates {
	r := rates{}
	for _, row := range rows {
		r[row.Currency] = append(r[row.Currency], row)
	}
	return r
}

// cadE8 uses the last rate before a day that has none, such as a weekend, and the first there is for days before it.
func (r rates) cadE8(currency, on string) (int64, bool) {
	if currency == "CAD" {
		return e8, true
	}
	list := r[currency]
	if len(list) == 0 {
		return 0, false
	}
	later := sort.Search(len(list), func(i int) bool { return list[i].RateOn > on })
	return list[max(later-1, 0)].CadE8, true
}

func (r rates) convert(cents int64, from, to, on string) (int64, bool) {
	if from == to {
		return cents, true
	}
	by, ok := r.cadE8(from, on)
	if !ok {
		return 0, false
	}
	over, ok := r.cadE8(to, on)
	if !ok {
		return 0, false
	}
	return scaled(cents, by, over), true
}

// LatestRateOn is the day of the newest exchange rate for a currency, or empty.
func (s *Store) LatestRateOn(ctx context.Context, currency string) (string, error) {
	on, err := db.New(s.sql).GetLatestRateOn(ctx, currency)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return on, err
}

// SaveRates replaces any rates for the same days.
func (s *Store) SaveRates(ctx context.Context, list []Rate) error {
	if len(list) == 0 {
		return nil
	}
	cache := &s.ledgers
	cache.mu.Lock()
	defer cache.mu.Unlock()
	cache.downloads++
	cache.market = nil
	return s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		for _, rate := range list {
			if err := q.PutRate(ctx, db.PutRateParams{Currency: rate.Currency, RateOn: rate.On, CadE8: rate.CADE8}); err != nil {
				return err
			}
		}
		return nil
	})
}
