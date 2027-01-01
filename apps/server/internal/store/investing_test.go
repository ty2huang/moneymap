package store

import (
	"slices"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	tfsa     = homev1.AccountType_ACCOUNT_TYPE_TFSA
	rrsp     = homev1.AccountType_ACCOUNT_TYPE_RRSP
	fhsa     = homev1.AccountType_ACCOUNT_TYPE_FHSA
	taxable  = homev1.AccountType_ACCOUNT_TYPE_NON_REGISTERED
	mortgage = homev1.AccountType_ACCOUNT_TYPE_MORTGAGE

	cadCurrency = homev1.Currency_CURRENCY_CAD
	usdCurrency = homev1.Currency_CURRENCY_USD
	buy         = homev1.Side_SIDE_BUY
	sell        = homev1.Side_SIDE_SELL
)

func (f *fixture) open(kind homev1.AccountType, currency homev1.Currency, startOn string, startCents int64, owner string) string {
	f.t.Helper()
	id := newID()
	a := &homev1.Account{Name: "Account " + id, Type: kind, Currency: currency, StartOn: startOn, StartBalanceCents: startCents}
	if owner != "" {
		a.OwnerUserId = &owner
	}
	f.save(accountChange(create, id, a))
	return id
}

func transferChange(op homev1.Operation, id string, t *homev1.Transfer, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_Transfer{Transfer: t}}, names...)
}

func tradeChange(op homev1.Operation, id string, t *homev1.Trade, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_Trade{Trade: t}}, names...)
}

func assetChange(op homev1.Operation, id string, a *homev1.Asset, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_Asset{Asset: a}}, names...)
}

func valueChange(op homev1.Operation, id string, v *homev1.AssetValue, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_AssetValue{AssetValue: v}}, names...)
}

func roomChange(op homev1.Operation, id string, r *homev1.RoomEntry, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_RoomEntry{RoomEntry: r}}, names...)
}

func optional(text string) *string {
	if text == "" {
		return nil
	}
	return &text
}

// move sends cents on a day. received below zero leaves it out.
func (f *fixture) move(on, from, to string, sent, received int64) string {
	f.t.Helper()
	t := &homev1.Transfer{SentOn: on, ReceivedOn: on, FromAccountId: optional(from), ToAccountId: optional(to), SentCents: &sent}
	if received >= 0 {
		t.ReceivedCents = &received
	}
	id := newID()
	f.save(transferChange(create, id, t))
	return id
}

func trade(on string, side homev1.Side, account string, shares, price float64, feeCents int64) *homev1.Trade {
	return &homev1.Trade{
		TradedOn: on, Side: side, AccountId: account, Symbol: "ABC", Exchange: "TSX",
		SharesE8: proto.Int64(int64(shares * e8)), PriceE8: proto.Int64(int64(price * e8)), FeeCents: feeCents,
	}
}

func (f *fixture) trade(on string, side homev1.Side, account string, shares, price float64, feeCents int64) string {
	f.t.Helper()
	id := newID()
	f.save(tradeChange(create, id, trade(on, side, account, shares, price, feeCents)))
	return id
}

func (f *fixture) price(on string, price float64) {
	f.t.Helper()
	f.save(recordChange(create, &homev1.Record{Id: newID(), Kind: &homev1.Record_SharePrice{SharePrice: &homev1.SharePrice{
		Symbol: "ABC", Exchange: "TSX", Currency: cadCurrency, PricedOn: on, PriceE8: int64(price * e8),
	}}}))
}

func (f *fixture) rate(on string, cadE8 int64) {
	f.t.Helper()
	if err := f.SaveRates(f.t.Context(), []Rate{{Currency: "USD", On: on, CADE8: cadE8}}); err != nil {
		f.t.Fatal(err)
	}
}

func (f *fixture) held() []*homev1.Holding {
	f.t.Helper()
	answer, err := f.Holdings(f.t.Context(), viewer)
	if err != nil {
		f.t.Fatal(err)
	}
	return answer.GetHoldings()
}

func TestRulesForTransfers(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	card := f.open(homev1.AccountType_ACCOUNT_TYPE_CREDIT_CARD, cadCurrency, "2026-01-01", 0, "")
	id := f.move("2026-12-05", f.cad, card, 100_00, -1)
	set := func(t *homev1.Transfer, names ...string) *homev1.Change {
		return transferChange(update, id, t, names...)
	}

	f.refuse(set(&homev1.Transfer{ReceivedOn: "2026-12-04"}, "received_on"), homev1.Error_CODE_RECEIVED_BEFORE_SENT, "received_on")
	f.refuse(set(&homev1.Transfer{ReceivedCents: proto.Int64(100_01)}, "received_cents"), homev1.Error_CODE_RECEIVED_TOO_HIGH, "received_cents")
	f.refuse(set(&homev1.Transfer{ToAccountId: &f.cad}, "to_account_id"), homev1.Error_CODE_SAME_ACCOUNT, "to_account_id")
	f.refuse(set(&homev1.Transfer{ToAccountId: proto.String(newID())}, "to_account_id"), homev1.Error_CODE_NOT_FOUND, "to_account_id")
	f.refuse(set(&homev1.Transfer{SentCents: proto.Int64(0)}, "sent_cents"), homev1.Error_CODE_INVALID, "sent_cents")

	f.save(set(&homev1.Transfer{ToAccountId: &f.usd, ReceivedCents: proto.Int64(200_00)}, "to_account_id", "received_cents"))
	f.refuse(set(&homev1.Transfer{ToAccountId: &card}, "to_account_id"), homev1.Error_CODE_RECEIVED_TOO_HIGH, "received_cents")
	f.refuse(set(&homev1.Transfer{}, "to_account_id"), homev1.Error_CODE_RECEIVED_TOO_HIGH, "received_cents")
}

func TestATransferThatWasInADisabledAccountCanGoBack(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	savings := f.open(homev1.AccountType_ACCOUNT_TYPE_SAVINGS, cadCurrency, "2026-01-01", 0, "")
	id := f.move("2026-12-05", f.cad, savings, 100_00, -1)
	f.save(accountChange(update, savings, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))
	f.save(transferChange(remove, id, &homev1.Transfer{}))
	back := &homev1.Transfer{SentOn: "2026-12-05", ReceivedOn: "2026-12-05", FromAccountId: &f.cad, ToAccountId: &savings, SentCents: proto.Int64(100_00)}
	f.refuse(transferChange(create, newID(), back), homev1.Error_CODE_ACCOUNT_DISABLED, "to_account_id")
	f.save(transferChange(create, id, back))
	swapped := &homev1.Transfer{FromAccountId: &savings, ToAccountId: &f.cad}
	f.save(transferChange(update, id, swapped, "from_account_id", "to_account_id"))
}

func TestRulesForTrades(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	f.refuse(tradeChange(create, newID(), trade("2026-12-01", buy, f.cad, 1, 1, 0)), homev1.Error_CODE_NOT_INVESTMENT_ACCOUNT, "account_id")
	f.refuse(tradeChange(create, newID(), trade("2026-12-01", buy, account, 0, 1, 0)), homev1.Error_CODE_INVALID, "shares_e8")
	f.refuse(tradeChange(create, newID(), trade("2026-12-01", buy, account, 80_000_000, 80_000_000, 0)), homev1.Error_CODE_INVALID, "price_e8")

	lower := trade("2026-12-01", buy, account, 1, 1, 0)
	lower.Symbol, lower.Exchange = " abc ", "tsx"
	f.save(tradeChange(create, newID(), lower))
	if got := f.held(); len(got) != 1 || got[0].GetSymbol() != "ABC" || got[0].GetExchange() != "TSX" {
		t.Errorf("got %v", got)
	}
	f.refuse(accountChange(update, account, &homev1.Account{Type: homev1.AccountType_ACCOUNT_TYPE_SAVINGS}, "type"),
		homev1.Error_CODE_INVALID, "type")
}

func TestDeletingAnAccountTakesItsRecordsAlong(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	loan := f.open(mortgage, cadCurrency, "2026-01-01", 1000_00, "")
	f.move("2026-12-05", f.cad, account, 100_00, -1)
	f.move("2026-12-05", f.cad, loan, 40_00, -1)
	f.trade("2026-12-06", buy, account, 1, 50, 0)
	house := newID()
	f.save(assetChange(create, house, &homev1.Asset{Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE, LinkedAccountId: &loan}))
	if got := f.balance(f.cad); got != -140_00 {
		t.Fatalf("got %d", got)
	}
	for _, id := range []string{account, loan} {
		f.save(accountChange(update, id, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))
		f.save(accountChange(remove, id, &homev1.Account{}))
	}
	if got := f.balance(f.cad); got != 0 || len(f.held()) != 0 {
		t.Errorf("got %d and %v", got, f.held())
	}
	if row, err := db.New(f.sql).GetAsset(t.Context(), house); err != nil || row.LinkedAccountID != nil {
		t.Errorf("got %v, %v", row, err)
	}
}

func TestBalancesCountTransfersTradesAndPrices(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-06-01", 500_00, "")
	loan := f.open(mortgage, cadCurrency, "2026-01-01", 1000_00, "")
	f.move("2026-12-01", f.cad, account, 1000_00, 995_00)
	f.move("2026-12-01", f.cad, loan, 300_00, 200_00)
	f.move("2027-01-05", f.cad, account, 1000_00, -1)
	f.trade("2026-12-02", buy, account, 10, 50, 9_99)
	for name, want := range map[string]struct {
		id    string
		cents int64
	}{"chequing": {f.cad, -1300_00}, "investments": {account, 1485_01}, "loan": {loan, 800_00}} {
		if got := f.balance(want.id); got != want.cents {
			t.Errorf("%s: got %d, want %d", name, got, want.cents)
		}
	}
	f.price("2026-12-20", 60)
	if got := f.balance(account); got != 1585_01 {
		t.Errorf("with a new price: got %d", got)
	}
	f.trade("2026-12-21", sell, account, 4, 70, 0)
	if got := f.balance(account); got != 1685_01 {
		t.Errorf("after selling some higher: got %d", got)
	}
}

func TestAStartBalanceAlreadyHasEarlierTradesInIt(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-06-01", 1000_00, "")
	f.trade("2026-01-10", buy, account, 10, 50, 0)
	f.price("2026-05-31", 60)
	if got := f.balance(account); got != 1000_00 {
		t.Errorf("got %d", got)
	}
	f.price("2026-12-20", 75)
	if got := f.balance(account); got != 1150_00 {
		t.Errorf("got %d", got)
	}
}

func TestHoldings(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	f.trade("2026-02-01", buy, account, 10, 10, 5_00)
	f.trade("2026-02-02", buy, account, 10, 20, 0)
	f.trade("2026-02-03", sell, account, 5, 30, 0)
	got := f.held()[0]
	if got.GetSharesE8() != 15*e8 || got.GetAveragePriceE8() != 15*e8 || got.GetValueCents() != 450_00 ||
		got.GetGainCents() != 225_00 || got.GetPriceFromTradeOn() != "2026-02-03" || got.PricedOn != nil {
		t.Errorf("got %v", got)
	}
	f.price("2026-02-03", 12)
	if got := f.held()[0]; got.GetValueCents() != 180_00 || got.GetPricedOn() != "2026-02-03" || got.PriceFromTradeOn != nil {
		t.Errorf("a typed price is for the end of its day: got %v", got)
	}

	f.trade("2026-02-04", sell, account, 25, 12, 0)
	if got := f.held()[0]; got.GetSharesE8() != -10*e8 || got.GetAveragePriceE8() != 12*e8 || got.GetMissingTrades() {
		t.Errorf("sold short: got %v", got)
	}
	f.price("2026-02-05", 10)
	if got := f.held()[0]; got.GetGainCents() != 20_00 {
		t.Errorf("sold short: got %v", got)
	}
	f.trade("2026-02-06", buy, account, 10, 10, 0)
	if got := f.held(); len(got) != 0 {
		t.Errorf("all closed: got %v", got)
	}

	unpriced := trade("2026-03-01", buy, account, 3, 0, 0)
	unpriced.PriceE8 = nil
	f.save(tradeChange(create, newID(), unpriced))
	if got := f.held()[0]; got.GetSharesE8() != 3*e8 || got.AveragePriceE8 != nil || got.GainCents != nil || got.GetValueCents() != 30_00 {
		t.Errorf("without a price: got %v", got)
	}

	registered := f.open(tfsa, cadCurrency, "2026-01-01", 0, "u_1")
	f.trade("2026-04-01", sell, registered, 1, 10, 0)
	if got := f.held()[1]; !got.GetMissingTrades() || got.GainCents != nil {
		t.Errorf("sold more than was bought: got %v", got)
	}
}

func TestDollarsNeedAnExchangeRate(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	f.spend(f.usd, "2026-12-01", "", income, 100_00)
	balances := func() *homev1.GetBalancesResponse {
		answer, err := f.Balances(t.Context(), viewer)
		if err != nil {
			t.Fatal(err)
		}
		return answer
	}
	if got := balances(); got.Totals != nil {
		t.Errorf("got %v", got)
	}
	plan := f.open(tfsa, cadCurrency, "2026-01-01", 0, "u_1")
	f.save(roomChange(create, newID(), &homev1.RoomEntry{Plan: homev1.Plan_PLAN_TFSA, UserId: "u_1", AsOf: "2026-01-01"}))
	other := f.open(homev1.AccountType_ACCOUNT_TYPE_SAVINGS, usdCurrency, "2026-01-01", 0, "")
	moved := f.move("2026-12-02", other, plan, 10_00, -1)
	for _, id := range []string{f.usd, other} {
		f.save(accountChange(update, id, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))
	}
	if got := balances(); got.Totals != nil {
		t.Errorf("what arrived can't be worked out: got %v", got)
	}
	if room, err := f.ContributionRoom(t.Context(), viewer); err != nil || !slices.Equal(room.GetLeftOut(), []homev1.Currency{usdCurrency}) {
		t.Errorf("got %v, %v", room, err)
	}
	f.save(transferChange(remove, moved, &homev1.Transfer{}))
	dollarPlan := f.open(tfsa, usdCurrency, "2026-01-01", 0, "u_1")
	moved = f.move("2026-12-02", f.cad, dollarPlan, 10_00, -1)
	if room, err := f.ContributionRoom(t.Context(), viewer); err != nil || !slices.Equal(room.GetLeftOut(), []homev1.Currency{usdCurrency}) {
		t.Errorf("into dollars: got %v, %v", room, err)
	}
	f.save(transferChange(remove, moved, &homev1.Transfer{}))
	f.save(accountChange(update, f.usd, &homev1.Account{}, "disabled_on"))
	f.rate("2026-12-01", 1_30_000_000)
	f.rate("2026-12-18", 1_40_000_000)
	if got := balances().GetTotals(); got.GetCashCents() != 140_00 || got.GetNetWorthCents() != 140_00 {
		t.Errorf("got %v", got)
	}
	report, err := f.IncomeExpenses(t.Context(), viewer, homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_NET)
	if err != nil || len(report.GetCells()) != 1 || report.GetCells()[0].GetAmountCents() != 130_00 {
		t.Errorf("a report uses the rate of the day: got %v, %v", report, err)
	}
	f.move("2026-12-02", f.usd, f.cad, 50_00, -1)
	if got := f.balance(f.cad); got != 65_00 {
		t.Errorf("what arrived is estimated: got %d", got)
	}
}

func TestNetWorthByMonth(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	loan := f.open(mortgage, cadCurrency, "2026-02-15", 300_00, "")
	f.move("2026-01-05", f.cad, account, 100_00, -1)
	f.trade("2026-01-31", buy, account, 1, 100, 0)
	f.price("2026-04-10", 169)
	house := newID()
	f.save(
		assetChange(create, house, &homev1.Asset{
			Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE, PurchasedOn: proto.String("2026-02-15"),
			PurchasePriceCents: proto.Int64(500_00), LinkedAccountId: &loan,
		}),
		valueChange(create, newID(), &homev1.AssetValue{
			AssetId: house, ValuedOn: "2026-03-10", ValueCents: 550_00, Method: homev1.ValuationMethod_VALUATION_METHOD_APPRAISAL,
		}),
	)
	report, err := f.NetWorth(t.Context(), viewer, false)
	if err != nil {
		t.Fatal(err)
	}
	type point struct {
		on                                 string
		cash, investments, loans, netWorth int64
	}
	var got []point
	for _, p := range report.GetPoints() {
		totals := p.GetTotals()
		got = append(got, point{p.GetOn(), totals.GetCashCents(), totals.GetInvestmentsCents(), totals.GetLoansCents(), totals.GetNetWorthCents()})
	}
	want := []point{
		{"2026-01-31", -100_00, 100_00, 300_00, -300_00},
		{"2026-02-28", -100_00, 128_00, 300_00, 228_00},
		{"2026-03-31", -100_00, 159_00, 300_00, 309_00},
		{"2026-04-10", -100_00, 169_00, 300_00, 319_00},
	}
	if !slices.Equal(got, want) {
		t.Errorf("\n got %v\nwant %v", got, want)
	}

	f.save(assetChange(update, house, &homev1.Asset{SoldOn: proto.String("2026-04-01"), SoldPriceCents: proto.Int64(600_00)}, "sold_on", "sold_price_cents"))
	if report, err = f.NetWorth(t.Context(), viewer, false); err != nil || len(report.GetPoints()[3].GetTotals().GetAssets()) != 0 {
		t.Errorf("got %v, %v", report, err)
	}
}

func (f *fixture) daily() []*homev1.NetWorthPoint {
	f.t.Helper()
	report, err := f.NetWorth(f.t.Context(), viewer, true)
	if err != nil {
		f.t.Fatal(err)
	}
	return report.GetPoints()
}

func totalsFor(points []*homev1.NetWorthPoint, on string) *homev1.Totals {
	i := slices.IndexFunc(points, func(p *homev1.NetWorthPoint) bool { return p.GetOn() == on })
	if i < 0 {
		return nil
	}
	return points[i].GetTotals()
}

func TestNetWorthGoesBackFromTheStartBalances(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	f.rate("2026-03-01", 1_25_000_000)
	f.rate("2026-03-05", 1_50_000_000)
	start := func(id string, cents int64) {
		f.save(accountChange(update, id, &homev1.Account{StartOn: "2026-04-01", StartBalanceCents: cents}, "start_on", "start_balance_cents"))
	}
	start(f.cad, 1000_00)
	start(f.usd, 200_00)
	account := f.open(taxable, cadCurrency, "2026-04-01", 500_00, "")
	loan := f.open(mortgage, cadCurrency, "2026-04-01", 5000_00, "")
	spend := func(on, account string, cents int64) {
		f.save(change(create, newID(), &homev1.Transaction{
			HappenedOn: on, Type: expense, AccountId: account, AmountCents: &cents,
		}))
	}
	spend("2026-03-03", f.cad, 40_00)
	spend("2026-04-01", f.cad, 10_00)
	spend("2026-04-05", f.cad, 5_00)
	spend("2026-03-04", f.usd, 20_00)
	f.move("2026-03-10", f.cad, loan, 300_00, 250_00)
	f.move("2026-03-20", f.cad, account, 100_00, -1)
	f.trade("2026-03-02", buy, account, 10, 10, 1_00)
	f.price("2026-03-31", 20)
	f.price("2026-04-10", 30)

	points := f.daily()
	if first, last := points[0].GetOn(), points[len(points)-1].GetOn(); first != "2026-03-02" || last != "2026-04-10" || len(points) != 40 {
		t.Errorf("got %d days from %s to %s", len(points), first, last)
	}
	for _, want := range []struct {
		on                       string
		cash, investments, loans int64
	}{
		// 1000 + 40 + 300 + 100 in Canadian dollars, and 220 US dollars at 1.25.
		{"2026-03-02", 1440_00 + 275_00, 300_00, 5250_00},
		{"2026-03-03", 1400_00 + 275_00, 300_00 + 10_00*10/29, 5250_00},
		{"2026-03-04", 1400_00 + 250_00, 300_00 + 20_00*10/29, 5250_00},
		{"2026-03-05", 1400_00 + 300_00, 300_00 + 30_00*10/29, 5250_00},
		{"2026-03-31", 1000_00 + 300_00, 500_00, 5000_00},
		{"2026-04-01", 990_00 + 300_00, 510_00, 5000_00},
		{"2026-04-10", 985_00 + 300_00, 600_00, 5000_00},
	} {
		got := totalsFor(points, want.on)
		if got.GetCashCents() != want.cash || got.GetLoansCents() != want.loans || abs(got.GetInvestmentsCents()-want.investments) > 1_00 {
			t.Errorf("on %s: got %v, want %v", want.on, got, want)
		}
	}
}

// Whichever day an account's balance was last entered on, its history is the same.
func TestTheStartDateChangesNoNetWorth(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	for _, id := range []string{f.cad, f.usd} {
		if err := db.New(f.sql).DeleteAccount(t.Context(), id); err != nil {
			t.Fatal(err)
		}
	}
	f.rate("2025-01-01", 1_30_000_000)
	f.rate("2026-05-01", 1_40_000_000)
	if added, err := f.AddSample(t.Context(), owner); err != nil || !added {
		t.Fatal(added, err)
	}
	before := f.daily()
	for _, startOn := range []string{"2026-06-15", "2026-12-22", "2025-09-02"} {
		l, err := f.ledger(t.Context(), viewer)
		if err != nil {
			t.Fatal(err)
		}
		var changes []*homev1.Change
		for _, account := range l.accounts {
			balance, _ := l.balanceOn(account, dayBefore(startOn))
			changes = append(changes, accountChange(update, account.ID, &homev1.Account{StartOn: startOn, StartBalanceCents: balance}, "start_on", "start_balance_cents"))
		}
		f.save(changes...)
		after := f.daily()
		if len(after) < 400 {
			t.Fatalf("got only %d days", len(after))
		}
		for _, point := range after {
			if want := totalsFor(before, point.GetOn()); !proto.Equal(point.GetTotals(), want) {
				t.Fatalf("starting on %s: on %s, got %v, want %v", startOn, point.GetOn(), point.GetTotals(), want)
			}
		}
	}
}

func TestNetWorthSaysWhichTransfersItLeavesOut(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	f.save(accountChange(update, f.cad, &homev1.Account{StartOn: "2026-04-01"}, "start_on"))
	leftOutOn := func(on string) []string {
		t.Helper()
		l, err := f.ledger(t.Context(), viewer)
		if err != nil {
			t.Fatal(err)
		}
		// The account in US dollars is left out on every day itself.
		l.accounts = slices.DeleteFunc(slices.Clone(l.accounts), func(a db.Account) bool { return a.ID == f.usd })
		_, leftOut := l.totalsOn(on)
		return leftOut
	}
	f.move("2026-03-10", f.usd, f.cad, 100_00, -1)
	for on, want := range map[string]int{"2026-03-09": 1, "2026-03-10": 0, "2026-04-10": 0} {
		if got := leftOutOn(on); len(got) != want {
			t.Errorf("on %s: got %v", on, got)
		}
	}
}

func TestNetWorthSaysWhichPointsLeaveOutWhat(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	f.save(accountChange(update, f.usd, &homev1.Account{
		StartOn: "2026-01-01", DisabledOn: proto.String("2026-01-20"),
	}, "start_on", "disabled_on"))
	for isDaily, want := range map[bool][]homev1.Currency{true: {usdCurrency}, false: nil} {
		report, err := f.NetWorth(t.Context(), viewer, isDaily)
		if err != nil || !slices.Equal(report.GetLeftOut(), want) {
			t.Errorf("daily %t: got %v, %v", isDaily, report.GetLeftOut(), err)
		}
		for _, point := range report.GetPoints() {
			if got := point.GetLeftOut(); (len(got) > 0) != (point.GetOn() < "2026-01-20") {
				t.Errorf("daily %t, on %s: got %v", isDaily, point.GetOn(), got)
			}
		}
	}
}

func TestNetWorthStartsWithTheFirstActivity(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	account := f.open(taxable, cadCurrency, "2026-02-15", 0, "")
	check := func(want string) {
		t.Helper()
		if points := f.daily(); points[0].GetOn() != want {
			t.Errorf("got %s, want %s", points[0].GetOn(), want)
		}
	}
	check("2026-01-01")
	f.trade("2025-12-20", buy, account, 1, 10, 0)
	check("2025-12-20")
	f.move("2025-12-10", f.cad, account, 1_00, -1)
	check("2025-12-10")
	cents := int64(5_00)
	f.save(change(create, newID(), &homev1.Transaction{HappenedOn: "2025-11-30", Type: expense, AccountId: f.cad, AmountCents: &cents}))
	check("2025-11-30")
}

func TestNetWorthStartsWithTheFirstAccount(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	f.open(taxable, cadCurrency, "2026-02-15", 100_00, "")
	house := newID()
	f.save(assetChange(create, house, &homev1.Asset{
		Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE, PurchasedOn: proto.String("1998-06-01"),
		PurchasePriceCents: proto.Int64(500_00),
	}))
	report, err := f.NetWorth(t.Context(), viewer, false)
	if err != nil {
		t.Fatal(err)
	}
	first := report.GetPoints()[0]
	if first.GetOn() != "2026-01-31" || first.GetTotals().GetAssets()[0].GetValueCents() != 500_00 {
		t.Errorf("got %v", first)
	}
}

func TestNetWorthWithoutAccountsStartsWithTheFirstAsset(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	painting := newID()
	f.save(
		assetChange(create, newID(), &homev1.Asset{
			Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE, PurchasedOn: proto.String("2026-02-15"),
			PurchasePriceCents: proto.Int64(500_00),
		}),
		assetChange(create, painting, &homev1.Asset{Name: "Painting", Type: homev1.AssetType_ASSET_TYPE_VALUABLES}),
		valueChange(create, newID(), &homev1.AssetValue{
			AssetId: painting, ValuedOn: "2026-01-20", ValueCents: 80_00, Method: homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE,
		}),
	)
	report, err := f.NetWorth(t.Context(), viewer, false)
	if err != nil {
		t.Fatal(err)
	}
	var days []string
	for _, point := range report.GetPoints() {
		days = append(days, point.GetOn())
	}
	if want := []string{"2026-01-31", "2026-02-28", "2026-03-31", "2026-04-10"}; !slices.Equal(days, want) {
		t.Errorf("got %v, want %v", days, want)
	}
}

func TestAnAssetWithoutAnyDayCountsInNetWorth(t *testing.T) {
	f := setUpOn(t, "2026-04-10")
	piano, value := newID(), newID()
	f.save(assetChange(create, piano, &homev1.Asset{
		Name: "Piano", Type: homev1.AssetType_ASSET_TYPE_VALUABLES, PurchasePriceCents: proto.Int64(900_00),
	}))
	worth := func() (cents []int64) {
		t.Helper()
		report, err := f.NetWorth(t.Context(), viewer, false)
		if err != nil {
			t.Fatal(err)
		}
		for _, p := range report.GetPoints()[len(report.GetPoints())-2:] {
			var sum int64
			for _, asset := range p.GetTotals().GetAssets() {
				sum += asset.GetValueCents()
			}
			cents = append(cents, sum)
		}
		return cents
	}
	if got := worth(); !slices.Equal(got, []int64{900_00, 900_00}) {
		t.Errorf("without a day: got %v", got)
	}
	f.save(valueChange(create, value, &homev1.AssetValue{
		AssetId: piano, ValuedOn: "2026-04-02", ValueCents: 950_00, Method: homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE,
	}))
	if got := worth(); !slices.Equal(got, []int64{0, 950_00}) {
		t.Errorf("with a value: got %v", got)
	}
	f.save(valueChange(remove, value, &homev1.AssetValue{}))
	if got := worth(); !slices.Equal(got, []int64{900_00, 900_00}) {
		t.Errorf("with its only value deleted: got %v", got)
	}
}

func TestATradeWithoutASymbolYetChangesNothing(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 1000_00, "")
	unnamed := trade("2026-02-01", buy, account, 10, 10, 5_00)
	unnamed.Symbol = ""
	f.save(tradeChange(create, newID(), unnamed))
	if got := f.balance(account); got != 1000_00 {
		t.Errorf("got a balance of %d", got)
	}
	for _, mode := range []homev1.IncomeExpensesMode{
		homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_NET, homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_CASHFLOW,
	} {
		if report, err := f.IncomeExpenses(t.Context(), viewer, mode); err != nil || len(report.GetCells()) != 0 {
			t.Errorf("%v: got %v, %v", mode, report, err)
		}
	}
}

func TestIncomeAndExpenses(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	loan := f.open(mortgage, cadCurrency, "2026-01-01", 1000_00, "")
	dinner := f.add(expense, 100_00, 60_00)
	paid := f.add(income, 80_00, 0)
	f.save(linkChange(create, newID(), dinner, paid, 60_00))
	f.move("2026-11-05", f.cad, loan, 50_00, 30_00)
	f.move("2026-11-06", f.cad, account, 20_00, 18_00)
	f.move("2026-11-07", loan, f.cad, 5_00, -1)
	f.move("2026-11-07", f.cad, "", 30_00, 27_00)
	f.move("2026-11-07", "", loan, 30_00, 27_00)
	f.move("2026-11-07", "", account, 10_00, 9_00)
	f.save(transferChange(create, newID(), &homev1.Transfer{
		SentOn: "2026-11-07", ReceivedOn: "2026-11-07", FromAccountId: &f.cad, ToAccountId: &loan, ReceivedCents: proto.Int64(4_00),
	}))
	f.trade("2026-11-08", buy, account, 2, 5, 1_00)
	f.trade("2026-11-09", sell, account, 1, 6, 1_00)

	type cell struct {
		month, account string
		section        homev1.ReportCell_Section
		cents          int64
	}
	for mode, want := range map[homev1.IncomeExpensesMode][]cell{
		homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_NET: {
			{"2026-12", "", homev1.ReportCell_SECTION_INCOME, 20_00},
			{"2026-12", "", homev1.ReportCell_SECTION_EXPENSES, 40_00},
			{"2026-11", loan, homev1.ReportCell_SECTION_LOAN_INTEREST, 23_00},
			{"2026-11", f.cad, homev1.ReportCell_SECTION_TRANSFER_FEES, 5_00},
			{"2026-11", account, homev1.ReportCell_SECTION_TRANSFER_FEES, 1_00},
			{"2026-11", account, homev1.ReportCell_SECTION_TRADING_FEES, 2_00},
		},
		homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_CASHFLOW: {
			{"2026-12", "", homev1.ReportCell_SECTION_INCOME, 80_00},
			{"2026-12", "", homev1.ReportCell_SECTION_EXPENSES, 100_00},
			{"2026-11", loan, homev1.ReportCell_SECTION_LOAN_PAYMENTS, 79_00},
			{"2026-11", f.cad, homev1.ReportCell_SECTION_TRANSFER_FEES, 5_00},
			{"2026-11", account, homev1.ReportCell_SECTION_TRANSFER_FEES, 1_00},
			{"2026-11", account, homev1.ReportCell_SECTION_STOCK_TRADES, 6_00},
		},
	} {
		report, err := f.IncomeExpenses(t.Context(), viewer, mode)
		if err != nil {
			t.Fatal(err)
		}
		var got []cell
		for _, c := range report.GetCells() {
			got = append(got, cell{c.GetMonth(), c.GetAccountId(), c.GetSection(), c.GetAmountCents()})
		}
		if len(got) != len(want) {
			t.Errorf("%v: got %v", mode, got)
		}
		for _, c := range want {
			if !slices.Contains(got, c) {
				t.Errorf("%v: %v is missing from %v", mode, c, got)
			}
		}
	}
}

func (f *fixture) room(plan homev1.Plan) *homev1.ContributionRoom {
	f.t.Helper()
	answer, err := f.ContributionRoom(f.t.Context(), viewer)
	if err != nil {
		f.t.Fatal(err)
	}
	for _, person := range answer.GetPeople() {
		if person.GetPlan() == plan {
			return person
		}
	}
	return nil
}

func TestTFSARoom(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(tfsa, cadCurrency, "2025-01-01", 0, "u_1")
	other := f.open(tfsa, cadCurrency, "2025-01-01", 0, "u_1")
	const plan = homev1.Plan_PLAN_TFSA
	if got := f.room(plan); got == nil || got.RoomEntryId != nil {
		t.Fatalf("before an entry: got %v", got)
	}
	f.save(roomChange(create, newID(), &homev1.RoomEntry{Plan: plan, UserId: "u_1", AsOf: "2025-06-01", AmountCents: 10_000_00}))
	f.move("2025-05-30", account, f.cad, 100_00, -1)
	f.move("2025-05-31", f.cad, account, 999_00, -1)
	f.move("2025-06-01", f.cad, account, 4_000_00, -1)
	f.move("2025-07-01", account, f.cad, 1_000_00, -1)
	f.move("2025-08-01", account, other, 500_00, -1)
	f.move("2026-02-01", f.cad, account, 14_500_00, -1)
	f.move("2026-03-01", account, f.cad, 200_00, -1)
	got := f.room(plan)
	if got.GetFrom() != "2026-01-01" || got.GetStartCents() != 14_100_00 || got.GetLeftCents() != -200_00 ||
		len(got.GetContributions()) != 1 || len(got.GetWithdrawals()) != 1 {
		t.Errorf("got %v", got)
	}
	want := &homev1.NextRoom{On: "2027-01-01", AmountCents: 7_300_00, NewLimitCents: 7_500_00}
	if !proto.Equal(got.GetNext(), want) {
		t.Errorf("got %v, want %v", got.GetNext(), want)
	}
}

// The CRA's own examples: https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account/tax-payable-on-tfsas/examples-qualifying-portion-a-withdrawal.html
func TestAWithdrawalTakesOffATFSAExcess(t *testing.T) {
	const newLimit = 7_500_00
	for name, c := range map[string]struct {
		// Dollars. Withdrawals are below zero.
		moves           []int64
		left, comesBack int64
	}{
		"before and after an excess": {[]int64{3_000, 4_000, -2_000, 2_000, -1_500}, -500, 2_000},
		"more than the excess":       {[]int64{9_000, -3_700}, 0, 1_700},
		"and then more is added":     {[]int64{9_000, -3_700, 1_000}, -1_000, 1_700},
		"less than the excess":       {[]int64{9_000, -1_400}, -600, 0},
		"and then even more":         {[]int64{9_000, -1_400, 1_000}, -1_600, 0},
	} {
		for when, daysApart := range map[string]int{"on different days": 1, "on one day": 0} {
			t.Run(name+" "+when, func(t *testing.T) {
				f := setUpOn(t, "2026-12-22")
				account := f.open(tfsa, cadCurrency, "2026-01-01", 0, "u_1")
				const plan = homev1.Plan_PLAN_TFSA
				f.save(roomChange(create, newID(), &homev1.RoomEntry{Plan: plan, UserId: "u_1", AsOf: "2026-01-01", AmountCents: 7_000_00}))
				for i, dollars := range c.moves {
					on := dateOf("2026-03-01").AddDate(0, 0, i*daysApart).Format(time.DateOnly)
					if dollars > 0 {
						f.move(on, f.cad, account, dollars*100, -1)
					} else {
						f.move(on, account, f.cad, -dollars*100, -1)
					}
				}
				got := f.room(plan)
				if got.GetLeftCents() != c.left*100 {
					t.Errorf("left: got %d", got.GetLeftCents())
				}
				if next := got.GetNext().GetAmountCents(); next != (c.left+c.comesBack)*100+newLimit {
					t.Errorf("next year: got %d", next)
				}
			})
		}
	}
}

func TestATFSAExcessCarriesIntoTheNextYear(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(tfsa, cadCurrency, "2025-01-01", 0, "u_1")
	const plan = homev1.Plan_PLAN_TFSA
	f.save(roomChange(create, newID(), &homev1.RoomEntry{Plan: plan, UserId: "u_1", AsOf: "2025-01-01", AmountCents: 1_000_00}))
	f.move("2025-06-01", f.cad, account, 10_000_00, -1)
	f.move("2025-07-01", account, f.cad, 500_00, -1)
	f.move("2026-02-01", account, f.cad, 2_000_00, -1)
	got := f.room(plan)
	if got.GetStartCents() != -1_500_00 || got.GetLeftCents() != 0 || got.GetNext().GetAmountCents() != 8_000_00 {
		t.Errorf("got %v", got)
	}
}

func TestTFSALimit(t *testing.T) {
	for today, want := range map[string]*homev1.TFSALimit{
		"2026-12-31":                   {Year: 2026, AmountCents: 7_000_00},
		"2027-01-01":                   {Year: 2027, AmountCents: 7_500_00},
		startOf(lastKnownTFSAYear + 1): nil,
	} {
		answer, err := setUpOn(t, today).ContributionRoom(t.Context(), viewer)
		if err != nil {
			t.Fatal(err)
		}
		if got := answer.GetTfsaLimit(); !proto.Equal(got, want) {
			t.Errorf("on %s: got %v, want %v", today, got, want)
		}
	}
}

func TestFHSARoom(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(fhsa, cadCurrency, "2024-01-01", 0, "u_1")
	const plan = homev1.Plan_PLAN_FHSA
	entry := &homev1.RoomEntry{Plan: plan, UserId: "u_1", AsOf: "2024-03-01", AmountCents: 8_000_00}
	f.refuse(roomChange(create, newID(), entry), homev1.Error_CODE_REQUIRED, "lifetime_left_cents")
	entry.LifetimeLeftCents = proto.Int64(40_000_00)
	id := newID()
	f.save(roomChange(create, id, entry))
	f.move("2026-02-01", f.cad, account, 3_000_00, -1)
	got := f.room(plan)
	if got.GetStartCents() != 16_000_00 || got.GetLeftCents() != 13_000_00 || got.GetLifetimeLeftCents() != 37_000_00 {
		t.Errorf("got %v", got)
	}
	if next := got.GetNext(); next.GetAmountCents() != 16_000_00 || next.GetCarriedOverCents() != 8_000_00 || next.GetCappedByLifetime() {
		t.Errorf("got %v", next)
	}
	f.save(roomChange(update, id, &homev1.RoomEntry{LifetimeLeftCents: proto.Int64(12_000_00)}, "lifetime_left_cents"))
	if next := f.room(plan).GetNext(); next.GetAmountCents() != 9_000_00 || !next.GetCappedByLifetime() {
		t.Errorf("got %v", next)
	}
	f.save(roomChange(update, id, &homev1.RoomEntry{LifetimeLeftCents: proto.Int64(2_000_00)}, "lifetime_left_cents"))
	if next := f.room(plan).GetNext(); next.GetAmountCents() != -1_000_00 {
		t.Errorf("more than the lifetime limit stays over it next year: got %v", next)
	}
}

func TestRRSPRoom(t *testing.T) {
	f := setUpOn(t, "2026-05-31")
	account := f.open(rrsp, cadCurrency, "2024-01-01", 0, "u_1")
	first := f.open(fhsa, cadCurrency, "2024-01-01", 0, "u_1")
	const plan = homev1.Plan_PLAN_RRSP
	f.save(roomChange(create, newID(), &homev1.RoomEntry{Plan: plan, UserId: "u_1", AsOf: "2025-05-01", AmountCents: 20_000_00}))
	f.move("2025-06-01", f.cad, account, 5_000_00, -1)
	f.move("2026-02-01", f.cad, account, 1_000_00, -1)
	f.move("2026-02-02", first, account, 700_00, -1)
	got := f.room(plan)
	if got.GetFrom() != "2025-05-01" || got.GetLeftCents() != 14_000_00 || got.GetBufferCents() != 2_000_00 || got.Next != nil || got.DueFromYear != nil {
		t.Errorf("got %v", got)
	}
	june := setUpOn(t, "2026-06-01").now
	f.now = june
	if got := f.room(plan); got.GetDueFromYear() != 2025 {
		t.Errorf("got %v", got)
	}
}

func TestActivityHasNewestFirst(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	f.move("2026-12-05", f.cad, f.usd, 100_00, -1)
	f.move("2026-12-05", f.cad, f.usd, 100_00, -1)
	f.open(tfsa, cadCurrency, "2026-01-01", 0, "u_1")
	answer, err := f.Activity(t.Context(), viewer, 2)
	if err != nil {
		t.Fatal(err)
	}
	items := answer.GetItems()
	if len(items) != 2 || items[0].GetRecordType() != "account" || items[1].GetRecordType() != "transfer" || items[1].GetCount() != 2 {
		t.Errorf("got %v", items)
	}
}

func TestActivityTellsSettingsApart(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	common := homev1.CategorySuggestion_CATEGORY_SUGGESTION_MOST_COMMON
	f.save(householdChange(&homev1.HouseholdSettings{StartFrom: proto.String("2026")}, "start_from"))
	f.save(householdChange(&homev1.HouseholdSettings{CategorySuggestion: common}, "category_suggestion"))
	answer, err := f.Activity(t.Context(), viewer, 10)
	if err != nil {
		t.Fatal(err)
	}
	items := answer.GetItems()
	if len(items) != 2 || items[0].GetAction() != "category_suggestion_set" || items[0].GetDetail() != "most_common" ||
		items[1].GetAction() != "start_date_set" || items[1].GetDetail() != "2026" {
		t.Errorf("got %v", items)
	}
}

func TestActivityLeavesOutWhatFollowsFromADelete(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	account := f.open(taxable, cadCurrency, "2026-01-01", 0, "")
	f.move("2026-12-05", f.cad, account, 100_00, -1)
	f.trade("2026-12-06", buy, account, 1, 50, 0)
	f.save(accountChange(update, account, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))
	f.save(accountChange(remove, account, &homev1.Account{}))
	answer, err := f.Activity(t.Context(), viewer, 2)
	if err != nil {
		t.Fatal(err)
	}
	items := answer.GetItems()
	if len(items) != 2 || items[0].GetAction() != "deleted" || items[0].GetRecordType() != "account" || items[1].GetAction() != "disabled" {
		t.Errorf("got %v", items)
	}
}

func TestScaledRoundsAndNeverOverflows(t *testing.T) {
	const most = 1<<63 - 1
	for _, test := range []struct{ n, by, over, want int64 }{
		{5, 1, 2, 3}, {-5, 1, 2, -3}, {4, 1, 3, 1}, {-4, 1, 3, -1}, {maxE8, maxE8, e8 * e8 / 100, 810_000_000_000_000_000},
		{most, most, 1, most}, {-most, most, 1, -most}, {0, most, most, 0},
	} {
		if got := scaled(test.n, test.by, test.over); got != test.want {
			t.Errorf("scaled(%d, %d, %d) = %d, want %d", test.n, test.by, test.over, got, test.want)
		}
	}
}
