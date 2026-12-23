package store

import (
	"testing"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (f *fixture) unpricedTrade(on string, side homev1.Side, account string, shares float64) {
	f.t.Helper()
	t := trade(on, side, account, shares, 0, 0)
	t.PriceE8 = nil
	f.save(tradeChange(create, newID(), t))
}

func TestASplitChangesNoValue(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.trade("2026-02-01", buy, account, 10, 100, 0)
	f.price("2026-03-01", 120)
	f.trade("2026-04-01", buy, account, 30, 0, 0)
	if got := f.balance(account); got != 1200_00 {
		t.Errorf("got %d", got)
	}
	got := f.held()[0]
	if got.GetSharesE8() != 40*e8 || got.GetPriceE8() != 30*e8 || got.GetAveragePriceE8() != 25*e8 || got.GetGainCents() != 200_00 {
		t.Errorf("got %v", got)
	}
	f.price("2026-05-01", 31)
	if got := f.balance(account); got != 1240_00 {
		t.Errorf("got %d", got)
	}
}

func TestASplitOfSharesSoldShortChangesNoValue(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 5000_00, "")
	f.trade("2026-02-01", sell, account, 10, 100, 0)
	f.trade("2026-04-01", sell, account, 10, 0, 0)
	got := f.held()[0]
	if got.GetSharesE8() != -20*e8 || got.GetPriceE8() != 50*e8 || got.GetValueCents() != -1000_00 || got.GetGainCents() != 0 {
		t.Errorf("got %v", got)
	}
	if got := f.balance(account); got != 5000_00 {
		t.Errorf("got %d", got)
	}
	f.trade("2026-05-01", buy, account, 15, 0, 0)
	if got := f.held()[0]; got.GetSharesE8() != -5*e8 || got.GetPriceE8() != 200*e8 || got.GetGainCents() != 0 {
		t.Errorf("a reverse split: got %v", got)
	}
}

func TestASplitCountsBeforeOtherTradesOfItsDay(t *testing.T) {
	const day = "2026-04-01"
	for name, sameDay := range map[string]func(f *fixture, account, other string){
		"after the split": func(f *fixture, account, other string) {
			f.trade(day, buy, account, 30, 0, 0)
			f.trade(day, sell, account, 4, 25, 0)
			f.trade(day, buy, other, 30, 0, 0)
		},
		"before the split": func(f *fixture, account, other string) {
			f.trade(day, sell, account, 4, 25, 0)
			f.trade(day, buy, account, 30, 0, 0)
			f.trade(day, buy, other, 30, 0, 0)
		},
	} {
		t.Run(name, func(t *testing.T) {
			f := setUpOn(t, "2026-12-22")
			account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
			other := f.open(tfsa, cadCurrency, "2026-01-01", 1000_00, "u_1")
			f.trade("2026-02-01", buy, account, 10, 100, 0)
			f.trade("2026-02-01", buy, other, 10, 100, 0)
			sameDay(f, account, other)
			for _, id := range []string{account, other} {
				if got := f.balance(id); got != 1000_00 {
					t.Errorf("got %d", got)
				}
			}
			for _, h := range f.held() {
				if h.GetPriceE8() != 25*e8 || h.GetAveragePriceE8() != 25*e8 || h.GetGainCents() != 0 {
					t.Errorf("got %v", h)
				}
			}
		})
	}
}

func TestSharesCanSplitOnTheDayTheyWereBought(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.trade("2026-04-01", buy, account, 10, 100, 0)
	f.trade("2026-04-01", buy, account, 30, 0, 0)
	if got := f.held()[0]; got.GetPriceE8() != 25*e8 || got.GetGainCents() != 0 || f.balance(account) != 1000_00 {
		t.Errorf("got %v and %d", got, f.balance(account))
	}
}

func TestASplitCountsSharesWithoutAPrice(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.unpricedTrade("2026-02-01", buy, account, 10)
	f.trade("2026-02-02", buy, account, 10, 100, 0)
	f.trade("2026-04-01", buy, account, 20, 0, 0)
	if got := f.held()[0]; got.GetSharesE8() != 40*e8 || got.GetPriceE8() != 50*e8 {
		t.Errorf("got %v", got)
	}
	if got := f.balance(account); got != 1000_00 {
		t.Errorf("got %d", got)
	}
}

func TestSharesThatWereNeverBoughtHaveNoValue(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(tfsa, cadCurrency, "2026-01-01", 1000_00, "u_1")
	f.trade("2026-02-01", sell, account, 10, 100, 0)
	f.price("2026-12-01", 150)
	if got := f.held()[0]; !got.GetMissingTrades() || got.ValueCents != nil || got.GainCents != nil {
		t.Errorf("got %v", got)
	}
	if got := f.balance(account); got != 1000_00 {
		t.Errorf("a new price: got %d", got)
	}
}

func TestASaleCanBeAddedBeforeItsPurchase(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(tfsa, cadCurrency, "2026-01-01", 1000_00, "u_1")
	f.trade("2026-02-01", sell, account, 10, 110, 0)
	f.trade("2026-02-01", buy, account, 10, 100, 0)
	f.price("2026-12-01", 200)
	if got := f.balance(account); got != 1100_00 || len(f.held()) != 0 {
		t.Errorf("got %d and %v", got, f.held())
	}
}

func TestBuyingAfterAMissingPurchaseFillsItFirst(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(tfsa, cadCurrency, "2026-01-01", 1000_00, "u_1")
	f.trade("2026-02-01", sell, account, 10, 100, 0)
	f.trade("2026-03-01", buy, account, 15, 100, 0)
	f.price("2026-04-01", 150)
	if got := f.held()[0]; got.GetSharesE8() != 5*e8 || f.balance(account) != 1250_00 {
		t.Errorf("got %v and %d", got, f.balance(account))
	}
	f.trade("2026-05-01", buy, account, 5, 0, 0)
	f.price("2026-06-01", 75)
	if got := f.balance(account); got != 1250_00 {
		t.Errorf("after a split: got %d", got)
	}
}

func TestSellingSharesBoughtWithoutAPriceIsNotAShortSale(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	f.unpricedTrade("2026-02-01", buy, account, 10)
	f.trade("2026-03-01", sell, account, 10, 100, 0)
	f.price("2026-04-01", 150)
	if got := f.balance(account); got != 1000_00 {
		t.Errorf("got %d", got)
	}
	f.trade("2026-05-01", sell, account, 2, 150, 0)
	f.price("2026-06-01", 100)
	if got := f.balance(account); got != 1100_00 || f.held()[0].GetSharesE8() != -2*e8 {
		t.Errorf("a short sale after it: got %d and %v", got, f.held())
	}
}
