package market

import (
	"context"
	"errors"
	"log/slog"
	"slices"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

const (
	// Yahoo's prices are up to 20 minutes behind the market anyway.
	checkEvery = 30 * time.Minute
	firstRetry = time.Minute
	// How long to leave a share that Yahoo doesn't know, or that it has no usable answer for.
	unknownFor = 24 * time.Hour
	// Asked for again each time, because a day's price can come late or change.
	overlapDays = 10
	// After this many shares in one go, the problem is more likely Yahoo or the connection.
	mostFailures = 3
)

// Keeper keeps the prices of the shares that a household has traded up to date.
type Keeper struct {
	yahoo   *Yahoo
	records *store.Store
	wake    chan struct{}

	// Only Run uses these. Every share is checked once in each round, which starts at round.
	round   time.Time
	checked map[store.Listing]check
}

type check struct {
	at time.Time
	// The earliest day that was ever asked for. Yahoo may not have prices from that far back.
	from string
	// The last trade when it was checked. Yahoo may not have prices up to then.
	lastTrade  string
	leaveUntil time.Time
	failedAt   time.Time
}

func NewKeeper(yahoo *Yahoo, records *store.Store) *Keeper {
	return &Keeper{yahoo: yahoo, records: records, wake: make(chan struct{}, 1), checked: map[store.Listing]check{}}
}

// TradesChanged makes Run look for shares that it doesn't have prices for yet. It never waits.
func (k *Keeper) TradesChanged() {
	select {
	case k.wake <- struct{}{}:
	default:
	}
}

func (k *Keeper) Search(ctx context.Context, text string) ([]store.Security, error) {
	return k.yahoo.Search(ctx, text)
}

// Run downloads prices until ctx ends, and calls changed after saving some.
func (k *Keeper) Run(ctx context.Context, changed func()) {
	retry := firstRetry
	for {
		if time.Since(k.round) >= checkEvery {
			k.round = time.Now()
		}
		hasNew, err := k.update(ctx)
		if hasNew {
			changed()
		}
		wait, wake := time.Until(k.round.Add(checkEvery)), k.wake
		switch {
		case ctx.Err() != nil:
			return
		case err != nil:
			// A new trade can wait too, because it would run into the same problem.
			wait, wake, retry = retry, nil, min(retry*2, checkEvery)
			slog.Warn("couldn't get share prices", "error", err, "retry", wait)
		default:
			retry = firstRetry
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-wake:
			timer.Stop()
		case <-timer.C:
		}
	}
}

// update goes on after a problem with a single share, and only returns an error if it's more likely about all of them.
func (k *Keeper) update(ctx context.Context) (hasNew bool, err error) {
	listings, err := k.records.TradedListings(ctx)
	if err != nil {
		return false, err
	}
	// Those that failed go last, so that they never keep the others from their turn.
	slices.SortStableFunc(listings, func(a, b store.TradedListing) int {
		return k.checked[a.Listing].failedAt.Compare(k.checked[b.Listing].failedAt)
	})
	var failed []store.Listing
	var failure error
	hasAnswer := false
	for _, of := range listings {
		if _, ok := yahooSymbol(of.Listing); !ok {
			continue
		}
		last := k.checked[of.Listing]
		from, ok := k.neededFrom(of, last)
		if !ok {
			continue
		}
		start, err := time.Parse(time.DateOnly, from)
		if err != nil {
			return hasNew, err
		}
		security, closes, err := k.yahoo.Closes(ctx, of.Listing, start)
		if ctx.Err() != nil {
			return hasNew, ctx.Err()
		}
		if errors.Is(err, ErrUnavailable) {
			last.failedAt, failure = time.Now(), err
			k.checked[of.Listing] = last
			if failed = append(failed, of.Listing); len(failed) == mostFailures {
				return hasNew, err
			}
			continue
		}
		hasAnswer = true
		now := check{at: time.Now(), from: from, lastTrade: of.LastOn}
		if last.from != "" {
			now.from = min(from, last.from)
		}
		if err != nil {
			now.leaveUntil = now.at.Add(unknownFor)
		} else if isNew, err := k.records.SaveCloses(ctx, security, closes); err != nil {
			return hasNew, err
		} else if isNew {
			hasNew = true
		}
		k.checked[of.Listing] = now
	}
	if !hasAnswer {
		return hasNew, failure
	}
	for _, listing := range failed {
		last := k.checked[listing]
		last.leaveUntil = k.round.Add(checkEvery)
		k.checked[listing] = last
	}
	return hasNew, nil
}

// neededFrom is the first day to ask for, if anything is missing.
func (k *Keeper) neededFrom(of store.TradedListing, last check) (string, bool) {
	if time.Now().Before(last.leaveUntil) {
		return "", false
	}
	isMissingStart := of.PricedFrom == "" || of.PricedFrom > of.FirstOn
	if isMissingStart && (last.from == "" || of.FirstOn < last.from) {
		return of.FirstOn, true
	}
	isMissingEnd := of.PricedTo < of.LastOn && last.lastTrade < of.LastOn
	isDue := of.IsHeld && last.at.Before(k.round)
	if !isMissingEnd && !isDue {
		return "", false
	}
	if of.PricedTo == "" {
		return of.FirstOn, true
	}
	day, err := time.Parse(time.DateOnly, of.PricedTo)
	if err != nil {
		return "", false
	}
	return day.AddDate(0, 0, -overlapDays).Format(time.DateOnly), true
}
