package store

import (
	"testing"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (f *fixture) closes(currency string, closes ...Close) bool {
	f.t.Helper()
	security := Security{Listing: Listing{"ABC", "TSX"}, Name: "Alphabet Soup", Currency: currency}
	changed, err := f.SaveCloses(f.t.Context(), security, closes)
	if err != nil {
		f.t.Fatal(err)
	}
	return changed
}

func TestTheLatestPriceCounts(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.trade("2026-12-01", buy, account, 10, 100, 0)
	if got := f.held()[0]; got.GetPriceFromTradeOn() != "2026-12-01" || got.GetName() != "" {
		t.Errorf("got %v", got)
	}

	f.closes("CAD", Close{"2026-12-18", 110 * e8}, Close{"2026-12-21", 120 * e8}, Close{"2026-12-23", 500 * e8})
	got := f.held()[0]
	if got.GetPriceE8() != 120*e8 || got.GetMarketPriceOn() != "2026-12-21" || got.PriceFromTradeOn != nil || got.GetName() != "Alphabet Soup" {
		t.Errorf("downloaded, with one from tomorrow: got %v", got)
	}
	if got := f.balance(account); got != 1200_00 {
		t.Errorf("got %d", got)
	}

	f.price("2026-12-21", 130)
	if got := f.held()[0]; got.GetPriceE8() != 130*e8 || got.GetPricedOn() != "2026-12-21" || got.MarketPriceOn != nil {
		t.Errorf("typed in for the same day: got %v", got)
	}
	f.closes("CAD", Close{"2026-12-22", 125 * e8})
	if got := f.held()[0]; got.GetPriceE8() != 125*e8 || got.GetMarketPriceOn() != "2026-12-22" {
		t.Errorf("downloaded the day after: got %v", got)
	}
}

func TestDownloadedPricesAreConvertedToTheAccountsCurrency(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.trade("2026-12-01", buy, account, 10, 100, 0)
	f.closes("USD", Close{"2026-12-21", 100 * e8})
	if got := f.held()[0]; got.GetPriceE8() != 100*e8 || got.GetPriceFromTradeOn() == "" {
		t.Errorf("without an exchange rate: got %v", got)
	}
	f.rate("2026-12-21", 1.4*e8)
	if got := f.held()[0]; got.GetPriceE8() != 140*e8 || got.GetValueCents() != 1400_00 {
		t.Errorf("got %v", got)
	}
	f.rate("2026-12-21", 1.5*e8)
	if got := f.held()[0]; got.GetPriceE8() != 150*e8 {
		t.Errorf("after the rate changed: got %v", got)
	}
}

func TestSharesThatCostNothingGetDownloadedPrices(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	f.trade("2026-12-01", buy, account, 10, 0, 0)
	f.closes("CAD", Close{"2026-12-21", 120 * e8})
	if got := f.held()[0]; got.GetPriceE8() != 120*e8 || f.balance(account) != 1200_00 {
		t.Errorf("got %v and a balance of %d", got, f.balance(account))
	}
}

func TestADownloadedPriceFromBeforeASplitIsScaled(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.trade("2026-02-01", buy, account, 10, 100, 0)
	f.closes("CAD", Close{"2026-03-31", 120 * e8})
	f.trade("2026-04-01", buy, account, 30, 0, 0)
	if got := f.held()[0]; got.GetPriceE8() != 30*e8 || got.GetMarketPriceE8() != 120*e8 || got.GetValueCents() != 1200_00 {
		t.Errorf("got %v", got)
	}
	f.closes("CAD", Close{"2026-04-01", 31 * e8})
	if got := f.held()[0]; got.GetPriceE8() != 31*e8 || got.GetValueCents() != 1240_00 {
		t.Errorf("on the day of the split: got %v", got)
	}
}

func TestSavingTheSamePricesAgainChangesNothing(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	price := Close{"2026-12-21", 120 * e8}
	if !f.closes("CAD", price) || f.closes("CAD", price) {
		t.Error("only the first time is a change")
	}
	price.E8++
	if !f.closes("CAD", price) {
		t.Error("another price for the same day is a change")
	}
	list, err := f.Securities(t.Context(), viewer)
	if err != nil || len(list) != 1 || list[0].GetName() != "Alphabet Soup" || list[0].GetCurrency() != cadCurrency {
		t.Errorf("got %v, %v", list, err)
	}
}

func TestWhichSharesNeedPrices(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	other := f.open(tfsa, cadCurrency, "2026-01-01", 1000_00, "u_1")
	add := func(symbol, exchange, on string, side homev1.Side, account string) {
		t.Helper()
		of := trade(on, side, account, 1, 1, 0)
		of.Symbol, of.Exchange = symbol, exchange
		f.save(tradeChange(create, newID(), of))
	}
	add("NOWHERE", "", "2026-02-01", buy, account)
	add("LATER", "TSX", "2026-12-23", buy, account)
	add("SOLD", "TSX", "2026-02-01", buy, account)
	add("SOLD", "TSX", "2026-03-01", sell, account)
	// One long and one short don't cancel out, because they're in different accounts.
	add("BOTH", "NYSE", "2026-02-01", buy, other)
	add("BOTH", "NYSE", "2026-04-01", sell, account)
	add("ABC", "TSX", "2026-02-01", buy, account)
	f.closes("CAD", Close{"2026-02-02", e8}, Close{"2026-12-21", e8})

	got, err := f.TradedListings(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	want := []TradedListing{
		{Listing: Listing{"ABC", "TSX"}, FirstOn: "2026-02-01", LastOn: "2026-02-01", IsHeld: true, PricedFrom: "2026-02-02", PricedTo: "2026-12-21"},
		{Listing: Listing{"BOTH", "NYSE"}, FirstOn: "2026-02-01", LastOn: "2026-04-01", IsHeld: true},
		{Listing: Listing{"SOLD", "TSX"}, FirstOn: "2026-02-01", LastOn: "2026-03-01"},
	}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got %v, want %v", got[i], want[i])
		}
	}
}
