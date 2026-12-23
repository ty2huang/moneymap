// Package rates keeps the household's exchange rates up to date. It only downloads them, so nobody learns anything about
// the household.
package rates

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// BankOfCanada publishes one rate each business day, by 4:30 PM in Ottawa: https://www.bankofcanada.ca/valet/docs
const BankOfCanada = "https://www.bankofcanada.ca/valet"

const (
	series   = "FXUSDCAD"
	currency = "USD"
	// The first day the bank has daily rates for.
	firstDay = "2017-01-03"

	checkEvery   = 6 * time.Hour
	firstRetry   = time.Minute
	fetchTimeout = 30 * time.Second
	maxAnswer    = 8 << 20
)

// Keep downloads new rates into records until ctx ends, and calls changed after saving some.
func Keep(ctx context.Context, source string, records *store.Store, changed func()) {
	retry := firstRetry
	for {
		added, err := update(ctx, source, records)
		wait := checkEvery
		switch {
		case ctx.Err() != nil:
			return
		case err != nil:
			wait, retry = retry, min(retry*2, checkEvery)
			slog.Warn("couldn't get exchange rates", "error", err, "retry", wait)
		default:
			retry = firstRetry
			if added > 0 {
				changed()
			}
		}
		timer := time.NewTimer(wait)
		select {
		case <-ctx.Done():
			timer.Stop()
			return
		case <-timer.C:
		}
	}
}

func update(ctx context.Context, source string, records *store.Store) (int, error) {
	from := firstDay
	latest, err := records.LatestRateOn(ctx, currency)
	if err != nil {
		return 0, err
	}
	if latest != "" {
		day, err := time.Parse(time.DateOnly, latest)
		if err != nil {
			return 0, err
		}
		from = day.AddDate(0, 0, 1).Format(time.DateOnly)
	}
	list, err := download(ctx, source, from)
	if err != nil {
		return 0, err
	}
	return len(list), records.SaveRates(ctx, list)
}

func download(ctx context.Context, source, from string) ([]store.Rate, error) {
	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	address := source + "/observations/" + series + "/json?" + url.Values{"start_date": {from}}.Encode()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return nil, err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the bank answered %s", response.Status)
	}
	var answer struct {
		Observations []map[string]json.RawMessage `json:"observations"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswer)).Decode(&answer); err != nil {
		return nil, err
	}
	var list []store.Rate
	for _, observation := range answer.Observations {
		rate, ok, err := read(observation)
		if err != nil {
			return nil, err
		}
		if ok && rate.On >= from {
			list = append(list, rate)
		}
	}
	return list, nil
}

// read skips days without a rate, such as holidays.
func read(observation map[string]json.RawMessage) (store.Rate, bool, error) {
	var day string
	if err := json.Unmarshal(observation["d"], &day); err != nil {
		return store.Rate{}, false, fmt.Errorf("a rate without a day: %w", err)
	}
	if _, err := time.Parse(time.DateOnly, day); err != nil {
		return store.Rate{}, false, err
	}
	var value struct {
		V string `json:"v"`
	}
	if raw, ok := observation[series]; ok {
		if err := json.Unmarshal(raw, &value); err != nil {
			return store.Rate{}, false, err
		}
	}
	if value.V == "" {
		return store.Rate{}, false, nil
	}
	cad, err := parseE8(value.V)
	return store.Rate{Currency: currency, On: day, CADE8: cad}, err == nil, err
}

func parseE8(text string) (int64, error) {
	const places = 8
	whole, fraction, _ := strings.Cut(text, ".")
	if len(fraction) > places {
		fraction = fraction[:places]
	}
	n, err := strconv.ParseInt(whole+fraction+strings.Repeat("0", places-len(fraction)), 10, 64)
	if err != nil || n <= 0 {
		return 0, fmt.Errorf("%q isn't a rate", text)
	}
	return n, nil
}
