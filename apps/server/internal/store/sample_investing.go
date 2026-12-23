package store

import (
	"time"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type sampleDays struct{ start, last time.Time }

// in is a day of a month counted from the first one, and whether it has come.
func (d sampleDays) in(month, day int) (string, bool) {
	date := d.start.AddDate(0, month, day-1)
	return date.Format(time.DateOnly), !date.After(d.last)
}

type samplePayment struct {
	day          int
	from, to     string
	sent         int64
	received     *int64
	perMonth     int64 // added to received each month
	description  string
	everyMonths  int
	arrivesAfter int // days
}

// addSampleInvesting adds everything that isn't spending: savings, investments, a home and its mortgage.
func addSampleInvesting(owner string, days sampleDays, chequing, savings, visa string, add func(*homev1.Record), account func(*homev1.Account) string) {
	const cad, usd = homev1.Currency_CURRENCY_CAD, homev1.Currency_CURRENCY_USD
	investing := func(name string, kind homev1.AccountType, currency homev1.Currency, last4 string, cents int64) string {
		return account(&homev1.Account{
			Name: name, Type: kind, Currency: currency, Last4: last4, StartBalanceCents: cents, Institution: "Sample Invest", OwnerUserId: &owner,
		})
	}
	tfsa := investing("Tax-Free Savings", homev1.AccountType_ACCOUNT_TYPE_TFSA, cad, "0005", 12_400_00)
	rrsp := investing("Retirement Savings", homev1.AccountType_ACCOUNT_TYPE_RRSP, cad, "0006", 31_800_00)
	trading := investing("US Trading", homev1.AccountType_ACCOUNT_TYPE_NON_REGISTERED, usd, "0007", 6_000_00)
	mortgage := account(&homev1.Account{
		Name: "Cottage Mortgage", Type: homev1.AccountType_ACCOUNT_TYPE_MORTGAGE, Currency: cad, Last4: "0008",
		StartBalanceCents: 164_200_00, InterestRateE3: proto.Int32(4_390),
	})

	for _, payment := range []samplePayment{
		{day: 2, from: chequing, to: savings, sent: 200_00, description: "Monthly savings", everyMonths: 1},
		{day: 6, from: chequing, to: tfsa, sent: 250_00, everyMonths: 1, arrivesAfter: 1},
		{day: 16, from: chequing, to: mortgage, sent: 985_00, received: proto.Int64(384_30), perMonth: 1_41, everyMonths: 1},
		{day: 21, from: chequing, to: rrsp, sent: 600_00, everyMonths: 3},
		{day: 25, from: chequing, to: visa, sent: 1_050_00, description: "Card payment", everyMonths: 1},
		{day: 27, from: savings, to: trading, sent: 500_00, received: proto.Int64(361_20), everyMonths: 8, arrivesAfter: 2},
	} {
		for month := payment.everyMonths - 1; month < sampleMonths; month += payment.everyMonths {
			sentOn, _ := days.in(month, payment.day)
			receivedOn, isPast := days.in(month, payment.day+payment.arrivesAfter)
			if !isPast {
				continue
			}
			t := &homev1.Transfer{
				SentOn: sentOn, ReceivedOn: receivedOn, FromAccountId: &payment.from, ToAccountId: &payment.to,
				SentCents: &payment.sent, Description: payment.description,
			}
			if payment.received != nil {
				t.ReceivedCents = proto.Int64(*payment.received + int64(month)*payment.perMonth)
			}
			add(&homev1.Record{Id: newID(), Kind: &homev1.Record_Transfer{Transfer: t}})
		}
	}

	const buy, sell = homev1.Side_SIDE_BUY, homev1.Side_SIDE_SELL
	const shares, dollars = e8, e8
	for _, trade := range []struct {
		month, day              int
		side                    homev1.Side
		account, symbol, listed string
		sharesE8, priceE8, fee  int64
		description             string
	}{
		{0, 8, buy, tfsa, "MADEUP", "TSX", 180 * shares, 31 * dollars, 0, "Whole market fund"},
		{0, 9, buy, rrsp, "MADEUP", "TSX", 640 * shares, 31*dollars + dollars/10, 0, ""},
		{1, 12, buy, rrsp, "BOND.X", "TSX", 410 * shares, 24*dollars + dollars/4, 4_95, ""},
		{2, 6, buy, trading, "ACME", "NASDAQ", 24 * shares, 142*dollars + dollars/2, 1_00, ""},
		{4, 8, buy, tfsa, "MADEUP", "TSX", 32 * shares, 32*dollars + dollars*3/4, 0, ""},
		{7, 10, buy, trading, "ORBIT", "NYSE", 12 * shares, 88 * dollars, 1_00, ""},
		{9, 3, buy, trading, "ACME", "NASDAQ", 72 * shares, 0, 0, "4 for 1 split"},
		{10, 8, buy, tfsa, "MADEUP", "TSX", 40*shares + shares/2, 35*dollars + dollars/5, 0, ""},
		{12, 14, sell, trading, "ACME", "NASDAQ", 30 * shares, 47*dollars + dollars/5, 1_00, ""},
		{13, 5, sell, rrsp, "BOND.X", "TSX", 60 * shares, 23*dollars + dollars*9/10, 4_95, ""},
	} {
		on, _ := days.in(trade.month, trade.day)
		add(&homev1.Record{Id: newID(), Kind: &homev1.Record_Trade{Trade: &homev1.Trade{
			TradedOn: on, Side: trade.side, AccountId: trade.account, Symbol: trade.symbol, Exchange: trade.listed,
			SharesE8: &trade.sharesE8, PriceE8: &trade.priceE8, FeeCents: trade.fee, Description: trade.description,
		}}})
	}
	lastMonth, _ := days.in(sampleMonths-2, 28)
	for _, price := range []struct {
		symbol, listed string
		currency       homev1.Currency
		priceE8        int64
	}{
		{"MADEUP", "TSX", cad, 36*dollars + dollars*2/5},
		{"ACME", "NASDAQ", usd, 49*dollars + dollars*3/10},
		{"ORBIT", "NYSE", usd, 79*dollars + dollars*4/5},
	} {
		add(&homev1.Record{Id: newID(), Kind: &homev1.Record_SharePrice{SharePrice: &homev1.SharePrice{
			Symbol: price.symbol, Exchange: price.listed, Currency: price.currency, PricedOn: lastMonth, PriceE8: price.priceE8,
		}}})
	}

	cottage, car := newID(), newID()
	bought := func(monthsBefore int) *string {
		return proto.String(days.start.AddDate(0, -monthsBefore, 13).Format(time.DateOnly))
	}
	add(&homev1.Record{Id: cottage, Kind: &homev1.Record_Asset{Asset: &homev1.Asset{
		Name: "Lakeside Cottage", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE, PurchasedOn: bought(0),
		PurchasePriceCents: proto.Int64(248_000_00), LinkedAccountId: &mortgage,
	}}})
	add(&homev1.Record{Id: car, Kind: &homev1.Record_Asset{Asset: &homev1.Asset{
		Name: "Family Car", Type: homev1.AssetType_ASSET_TYPE_VEHICLE, OwnerUserId: &owner, PurchasedOn: bought(0),
		PurchasePriceCents: proto.Int64(21_500_00),
	}}})
	for _, value := range []struct {
		month  int
		asset  string
		cents  int64
		method homev1.ValuationMethod
	}{
		{6, car, 18_900_00, homev1.ValuationMethod_VALUATION_METHOD_MARKET_COMPARISON},
		{9, cottage, 255_000_00, homev1.ValuationMethod_VALUATION_METHOD_PROPERTY_ASSESSMENT},
		{13, car, 16_800_00, homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE},
	} {
		on, _ := days.in(value.month, 15)
		add(&homev1.Record{Id: newID(), Kind: &homev1.Record_AssetValue{AssetValue: &homev1.AssetValue{
			AssetId: value.asset, ValuedOn: on, ValueCents: value.cents, Method: value.method,
		}}})
	}
	newYear := startOf(days.last.Year())
	add(&homev1.Record{Id: newID(), Kind: &homev1.Record_RoomEntry{RoomEntry: &homev1.RoomEntry{
		Plan: homev1.Plan_PLAN_TFSA, UserId: owner, AsOf: newYear, AmountCents: 9_350_00,
	}}})
}
