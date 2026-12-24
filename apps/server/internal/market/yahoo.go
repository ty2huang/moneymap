// Package market looks up shares on Yahoo Finance: their daily prices, and searches for them. The home computer asks
// Yahoo itself, so nobody else learns what a household holds. Yahoo learns which shares this internet address asks about,
// but not how many anyone has.
package market

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/time/rate"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// YahooFinance isn't an official API and has no documentation, so it can change or stop at any time.
const YahooFinance = "https://query1.finance.yahoo.com"

const (
	// Yahoo refuses the one that Go sends by itself.
	userAgent = "MoneyMap-Server"

	// Nobody knows Yahoo's real limit. People have measured about 2,000 an hour.
	perSecond, burst = 2, 4
	quietTime        = time.Minute

	fetchTimeout = 20 * time.Second
	maxAnswer    = 16 << 20
)

var (
	ErrUnavailable = errors.New("Yahoo Finance didn't answer")
	errUnknown     = errors.New("Yahoo Finance doesn't know the share")
	// It answers, but asking for the same share again won't help.
	errNoUse = errors.New("Yahoo Finance has no usable answer for the share")
)

// Yahoo spreads out its requests, whoever makes them.
type Yahoo struct {
	origin string
	pace   *rate.Limiter

	mu         sync.Mutex
	quietUntil time.Time // it said that there were too many requests
}

func NewYahoo(origin string) *Yahoo {
	return &Yahoo{origin: origin, pace: rate.NewLimiter(perSecond, burst)}
}

func (y *Yahoo) get(ctx context.Context, path string, query url.Values, answer any) error {
	ctx, cancel := context.WithTimeout(ctx, fetchTimeout)
	defer cancel()
	if err := y.pace.Wait(ctx); err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	if y.isQuiet() {
		return fmt.Errorf("%w: too many requests", ErrUnavailable)
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, y.origin+path+"?"+query.Encode(), nil)
	if err != nil {
		return err
	}
	request.Header.Set("User-Agent", userAgent)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		// Not the address, because it has the share in it and people may share their logs.
		var failed *url.Error
		if errors.As(err, &failed) {
			err = failed.Err
		}
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	defer func() { _ = response.Body.Close() }()
	switch response.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return errUnknown
	case http.StatusBadRequest, http.StatusUnprocessableEntity:
		return fmt.Errorf("%w: it said %s", errNoUse, response.Status)
	case http.StatusTooManyRequests:
		y.stayQuiet(response.Header.Get("Retry-After"))
		fallthrough
	default:
		return fmt.Errorf("%w: it said %s", ErrUnavailable, response.Status)
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, maxAnswer)).Decode(answer); err != nil {
		return fmt.Errorf("%w: %w", ErrUnavailable, err)
	}
	return nil
}

func (y *Yahoo) isQuiet() bool {
	y.mu.Lock()
	defer y.mu.Unlock()
	return time.Now().Before(y.quietUntil)
}

func (y *Yahoo) stayQuiet(retryAfter string) {
	wait := quietTime
	if seconds, err := strconv.Atoi(retryAfter); err == nil {
		wait = min(max(wait, time.Duration(seconds)*time.Second), 24*time.Hour)
	}
	y.mu.Lock()
	defer y.mu.Unlock()
	y.quietUntil = time.Now().Add(wait)
}

// Closes has every day from one on that Yahoo has a price for, the oldest first. The last can be today's, while the
// market is open.
func (y *Yahoo) Closes(ctx context.Context, of store.Listing, from time.Time) (store.Security, []store.Close, error) {
	symbol, ok := yahooSymbol(of)
	if !ok {
		return store.Security{}, nil, errUnknown
	}
	var answer struct {
		Chart struct {
			Result []chart `json:"result"`
		} `json:"chart"`
	}
	err := y.get(ctx, "/v8/finance/chart/"+url.PathEscape(symbol), url.Values{
		"interval": {"1d"}, "events": {"split"},
		"period1": {strconv.FormatInt(from.Unix(), 10)},
		// Always up to now, because Yahoo's prices are adjusted for every later split, and only those in the range are listed.
		"period2": {strconv.FormatInt(time.Now().AddDate(0, 0, 1).Unix(), 10)},
	}, &answer)
	if err != nil {
		return store.Security{}, nil, err
	}
	if len(answer.Chart.Result) != 1 {
		return store.Security{}, nil, fmt.Errorf("%w: it sent %d shares instead of one", errNoUse, len(answer.Chart.Result))
	}
	result := answer.Chart.Result[0]
	closes, err := result.closes()
	if err != nil {
		return store.Security{}, nil, err
	}
	if kind := result.Meta.InstrumentType; !isSupported(kind) {
		return store.Security{}, nil, errUnknown
	}
	return store.Security{Listing: of, Name: nameOf(result.Meta.InstrumentType, result.Meta.LongName, result.Meta.ShortName), Currency: result.Meta.Currency}, closes, nil
}

func isSupported(kind string) bool { return kind == "EQUITY" || kind == "ETF" }

// The long name of a preferred share, or of a Canadian receipt of a US company, is just the company's.
var needsShortName = regexp.MustCompile(`(?i)\b(PREF|PR|CDR)\b`)

func nameOf(kind, long, short string) string {
	if long == "" || (kind == "EQUITY" && needsShortName.MatchString(short)) {
		return strings.TrimSpace(short)
	}
	return strings.TrimSpace(long)
}

type chart struct {
	Meta struct {
		Currency       string `json:"currency"`
		LongName       string `json:"longName"`
		ShortName      string `json:"shortName"`
		InstrumentType string `json:"instrumentType"`
		GMTOffset      int    `json:"gmtoffset"` // seconds
	} `json:"meta"`
	Timestamp []int64 `json:"timestamp"`
	Events    struct {
		Splits map[string]struct {
			Date        int64   `json:"date"`
			Numerator   float64 `json:"numerator"`
			Denominator float64 `json:"denominator"`
		} `json:"splits"`
	} `json:"events"`
	Indicators struct {
		Quote []struct {
			// Null on some days, sometimes only until the next.
			Close []*float64 `json:"close"`
		} `json:"quote"`
	} `json:"indicators"`
}

// closes turns the prices back into what they were on the day, because Yahoo divides those from before a split.
func (c *chart) closes() ([]store.Close, error) {
	if len(c.Timestamp) == 0 {
		return nil, nil
	}
	if len(c.Indicators.Quote) != 1 || len(c.Indicators.Quote[0].Close) != len(c.Timestamp) {
		return nil, fmt.Errorf("%w: its days and prices don't match", errNoUse)
	}
	zone := time.FixedZone("", c.Meta.GMTOffset)
	list := make([]store.Close, 0, len(c.Timestamp))
	for i, at := range c.Timestamp {
		price := c.Indicators.Quote[0].Close[i]
		if price == nil {
			continue
		}
		then := *price
		for _, split := range c.Events.Splits {
			if at < split.Date && split.Numerator > 0 && split.Denominator > 0 {
				then *= split.Numerator / split.Denominator
			}
		}
		if e8 := toE8(then); e8 > 0 {
			list = append(list, store.Close{On: time.Unix(at, 0).In(zone).Format(time.DateOnly), E8: e8})
		}
	}
	return list, nil
}

// toE8 rounds off the noise in Yahoo's prices, which are 32-bit floating point numbers: 14.13 comes as 14.130000114440918.
// Those have about 7 digits. It's 0 for what can't be a price.
func toE8(price float64) int64 {
	const e8, most = 1e8, 9e15
	steps := 1e4
	if price >= 1000 {
		steps = 100
	}
	size := math.Round(price*steps) * (e8 / steps)
	if !(size > 0 && size <= most) {
		return 0
	}
	return int64(size)
}

// A symbol, with or without a class of shares, such as T, BRK.B or BCE.PR.A.
var symbolLike = regexp.MustCompile(`^[A-Z0-9]{1,6}([.-][A-Z0-9]{1,3}){0,2}$`)

// Search has the best matches first, only from exchanges in Canada and the US.
func (y *Yahoo) Search(ctx context.Context, text string) ([]store.Security, error) {
	plain := strings.ToUpper(strings.TrimSpace(text))
	if exchange, symbol, ok := strings.Cut(plain, ":"); ok {
		symbol, isKnown := yahooSymbol(store.Listing{Symbol: strings.TrimSpace(symbol), Exchange: strings.TrimSpace(exchange)})
		if !isKnown {
			return nil, nil
		}
		return y.search(ctx, symbol)
	}
	if strings.HasSuffix(plain, ".TO") || strings.HasSuffix(plain, ".V") || !symbolLike.MatchString(plain) {
		return y.search(ctx, plain)
	}
	symbol := dashed(plain)
	list, err := y.search(ctx, symbol)
	if err != nil {
		return nil, err
	}
	// Looking for T finds AT&T but not Telus, whose symbol is T too, and looking for RCI-B finds nothing.
	onTSX := store.Listing{Symbol: dotted(symbol), Exchange: "TSX"}
	for _, found := range list {
		if found.Listing == onTSX {
			return list, nil
		}
	}
	more, err := y.search(ctx, symbol+suffixes["TSX"])
	if err != nil {
		// Without this half, T would look like it's only AT&T.
		return nil, err
	}
	for _, found := range more {
		if found.Listing == onTSX {
			return append([]store.Security{found}, list...), nil
		}
	}
	return list, nil
}

func (y *Yahoo) search(ctx context.Context, text string) ([]store.Security, error) {
	var answer struct {
		Quotes []struct {
			Symbol    string `json:"symbol"`
			Exchange  string `json:"exchange"`
			QuoteType string `json:"quoteType"`
			LongName  string `json:"longname"`
			ShortName string `json:"shortname"`
		} `json:"quotes"`
	}
	err := y.get(ctx, "/v1/finance/search", url.Values{"q": {text}, "quotesCount": {"20"}, "newsCount": {"0"}}, &answer)
	if errors.Is(err, errUnknown) || errors.Is(err, errNoUse) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var list []store.Security
	for _, quote := range answer.Quotes {
		if !isSupported(quote.QuoteType) {
			continue
		}
		listing, ok := listingOf(quote.Symbol, quote.Exchange)
		if !ok {
			continue
		}
		list = append(list, store.Security{Listing: listing, Name: nameOf(quote.QuoteType, quote.LongName, quote.ShortName)})
	}
	return list, nil
}
