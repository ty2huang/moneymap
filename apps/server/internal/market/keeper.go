package market

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

const (
	// Yahoo's prices are up to 20 minutes behind the market anyway.
	checkEvery = 30 * time.Minute
	firstRetry = time.Minute
	// How long to leave a share that Yahoo doesn't know.
	unknownFor = 24 * time.Hour
	// Asked for again each time, because a day's price can come late or change.
	overlapDays = 10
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
	from     string
	leaveFor time.Time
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

// update stops at the first problem that isn't about a single share.
func (k *Keeper) update(ctx context.Context) (hasNew bool, err error) {
	listings, err := k.records.TradedListings(ctx)
	if err != nil {
		return false, err
	}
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
		if err != nil && !errors.Is(err, errUnknown) {
			return hasNew, err
		}
		now := check{at: time.Now(), from: from}
		if last.from != "" {
			now.from = min(from, last.from)
		}
		if err != nil {
			now.leaveFor = now.at.Add(unknownFor)
		} else if isNew, err := k.records.SaveCloses(ctx, security, closes); err != nil {
			return hasNew, err
		} else if isNew {
			hasNew = true
		}
		k.checked[of.Listing] = now
	}
	return hasNew, nil
}

// neededFrom is the first day to ask for, if anything is missing.
func (k *Keeper) neededFrom(of store.TradedListing, last check) (string, bool) {
	if time.Now().Before(last.leaveFor) {
		return "", false
	}
	isMissingStart := of.PricedFrom == "" || of.PricedFrom > of.FirstOn
	if isMissingStart && (last.from == "" || of.FirstOn < last.from) {
		return of.FirstOn, true
	}
	isMissingEnd := of.PricedTo < of.LastOn && last.at.IsZero()
	if !last.at.Before(k.round) || !(of.IsHeld || isMissingEnd) {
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
