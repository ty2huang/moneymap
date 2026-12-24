package market

import (
	"regexp"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/store"
)

// US symbols are the same on every exchange there, so Yahoo adds nothing to them. The names are how trades have them, in
// capitals.
var suffixes = map[string]string{
	"TSX": ".TO", "TSXV": ".V", "CSE": ".CN", "CBOE CANADA": ".NE",
	"NYSE": "", "NASDAQ": "", "NYSE ARCA": "", "NYSE AMERICAN": "", "CBOE US": "", "OTC": "",
	// Other names that people type.
	"TSX-V": ".V", "NEO": ".NE", "ARCA": "", "AMEX": "",
}

// exchanges are Yahoo's codes for the ones above. NASDAQ and OTC have several markets.
var exchanges = map[string]string{
	"TOR": "TSX", "VAN": "TSXV", "CNQ": "CSE", "NEO": "CBOE CANADA",
	"NYQ": "NYSE", "NMS": "NASDAQ", "NGM": "NASDAQ", "NCM": "NASDAQ", "PCX": "NYSE ARCA", "ASE": "NYSE AMERICAN", "BTS": "CBOE US",
	"PNK": "OTC", "OQB": "OTC", "OQX": "OTC",
}

// yahooSymbol is false for exchanges that aren't supported. Brokers write RCI.B, REI.UN, BCE.PR.A and ENB.PF.A, and Yahoo
// RCI-B, REI-UN, BCE-PA and ENB-PFA. It also has an ENB-PF-A with another price.
func yahooSymbol(of store.Listing) (string, bool) {
	suffix, ok := suffixes[of.Exchange]
	if !ok || of.Symbol == "" {
		return "", false
	}
	return dashed(of.Symbol) + suffix, true
}

func dashed(symbol string) string {
	return strings.NewReplacer(".PR.", "-P", ".PF.", "-PF", ".", "-").Replace(symbol)
}

var (
	preferred     = regexp.MustCompile(`-P([A-Z])$`)
	morePreferred = regexp.MustCompile(`-PF([A-Z])$`)
)

// dotted is the reverse of dashed.
func dotted(symbol string) string {
	symbol = morePreferred.ReplaceAllString(symbol, ".PF.$1")
	return strings.ReplaceAll(preferred.ReplaceAllString(symbol, ".PR.$1"), "-", ".")
}

// listingOf is false for exchanges that aren't supported.
func listingOf(yahooSymbol, exchangeCode string) (store.Listing, bool) {
	exchange, ok := exchanges[exchangeCode]
	if !ok {
		return store.Listing{}, false
	}
	symbol, ok := strings.CutSuffix(yahooSymbol, suffixes[exchange])
	return store.Listing{Symbol: dotted(symbol), Exchange: exchange}, ok && symbol != ""
}
