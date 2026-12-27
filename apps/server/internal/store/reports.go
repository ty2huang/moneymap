package store

import (
	"context"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// Reports are answers that callers share, so they must not change them.

func (s *Store) Balances(ctx context.Context, m member.Member) (*homev1.GetBalancesResponse, error) {
	l, err := s.ledger(ctx, m)
	if err != nil {
		return nil, err
	}
	return l.balancesReport(), nil
}

func (s *Store) NetWorth(ctx context.Context, m member.Member, isDaily bool) (*homev1.GetNetWorthResponse, error) {
	l, err := s.ledger(ctx, m)
	if err != nil {
		return nil, err
	}
	if !isDaily {
		return l.monthsReport(), nil
	}
	return l.netWorthReport(), nil
}

func (s *Store) Holdings(ctx context.Context, m member.Member) (*homev1.GetHoldingsResponse, error) {
	l, err := s.ledger(ctx, m)
	if err != nil {
		return nil, err
	}
	return l.holdingsReport(), nil
}

func (s *Store) ContributionRoom(ctx context.Context, m member.Member) (*homev1.GetContributionRoomResponse, error) {
	l, err := s.ledger(ctx, m)
	if err != nil {
		return nil, err
	}
	return l.roomReport(), nil
}

func (s *Store) IncomeExpenses(
	ctx context.Context, m member.Member, mode homev1.IncomeExpensesMode,
) (*homev1.GetIncomeExpensesResponse, error) {
	l, err := s.ledger(ctx, m)
	if err != nil {
		return nil, err
	}
	if mode == homev1.IncomeExpensesMode_INCOME_EXPENSES_MODE_CASHFLOW {
		return l.cashflowReport(), nil
	}
	return l.netReport(), nil
}

func (l *ledger) balances() *homev1.GetBalancesResponse {
	answer := &homev1.GetBalancesResponse{}
	for _, account := range l.accounts {
		balance, growth := l.balanceOn(account, l.today)
		row := &homev1.AccountBalance{AccountId: account.ID, BalanceCents: balance, GrowthCents: growth}
		if home, ok := l.rates.convert(balance, account.Currency, l.home, l.today); ok {
			row.BalanceHomeCents = &home
		}
		answer.Accounts = append(answer.Accounts, row)
	}
	if totals, leftOut := l.totalsOn(l.today); len(leftOut) == 0 {
		answer.Totals = totals
	}
	return answer
}

// netWorthStart is the first day that a balance or any activity is known for. An asset may have been bought decades before
// that, so assets only count without any accounts.
func (l *ledger) netWorthStart() string {
	first := l.today
	for _, account := range l.accounts {
		first = min(first, account.StartOn)
	}
	for _, t := range l.transactions {
		first = min(first, t.HappenedOn)
	}
	for _, t := range l.transfers {
		first = min(first, t.SentOn)
	}
	for _, t := range l.trades {
		first = min(first, t.TradedOn)
	}
	if len(l.accounts) > 0 {
		return first
	}
	for _, asset := range l.assets {
		if asset.PurchasedOn != nil {
			first = min(first, *asset.PurchasedOn)
		} else if values := l.assetValues[asset.ID]; len(values) > 0 {
			first = min(first, values[0].ValuedOn)
		}
	}
	return first
}

func (l *ledger) netWorth() *homev1.GetNetWorthResponse {
	answer := &homev1.GetNetWorthResponse{}
	leftOut := map[string]bool{}
	for day := dateOf(l.netWorthStart()); ; day = day.AddDate(0, 0, 1) {
		on := day.Format(time.DateOnly)
		totals, without := l.totalsOn(on)
		answer.Points = append(answer.Points, &homev1.NetWorthPoint{On: on, Totals: totals})
		for _, currency := range without {
			leftOut[currency] = true
		}
		if on >= l.today {
			break
		}
	}
	answer.LeftOut = currenciesNamed(sortedKeys(leftOut))
	return answer
}

// monthEnds leaves out the days that aren't the last of their month, or today.
func monthEnds(daily *homev1.GetNetWorthResponse) *homev1.GetNetWorthResponse {
	answer := &homev1.GetNetWorthResponse{LeftOut: daily.GetLeftOut()}
	for i, point := range daily.GetPoints() {
		isLast := i == len(daily.GetPoints())-1
		if isLast || monthOf(daily.GetPoints()[i+1].GetOn()) != monthOf(point.GetOn()) {
			answer.Points = append(answer.Points, point)
		}
	}
	return answer
}

func monthOf(on string) string { return on[:len("2006-01")] }

const maxActivity = 200

// Activity is newest first.
func (s *Store) Activity(ctx context.Context, m member.Member, limit uint32) (*homev1.ListActivityResponse, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	rows, err := db.New(s.sql).ListActivity(ctx, int64(min(limit, maxActivity)))
	if err != nil {
		return nil, err
	}
	answer := &homev1.ListActivityResponse{}
	for _, row := range rows {
		at, err := time.Parse(timeLayout, row.LastAt)
		if err != nil {
			return nil, err
		}
		answer.Items = append(answer.Items, &homev1.ActivityItem{
			UserId: row.UserID, At: timestamppb.New(at), Action: row.Action, RecordType: row.RecordType,
			Count: uint32(row.RecordCount), Name: row.Name, Detail: row.Detail,
		})
	}
	return answer, nil
}

type cellKey struct {
	month   string
	section homev1.ReportCell_Section
	// One or the other.
	categoryID, accountID string
}

type cells struct {
	ledger  *ledger
	sums    map[cellKey]int64
	leftOut map[string]bool
}

func (l *ledger) cells() *cells {
	return &cells{ledger: l, sums: map[cellKey]int64{}, leftOut: map[string]bool{}}
}

func (c *cells) add(on string, key cellKey, cents int64, currency string) {
	if cents == 0 {
		return
	}
	home, ok := c.ledger.rates.convert(cents, currency, c.ledger.home, on)
	if !ok {
		c.leftOut[currency] = true
		return
	}
	key.month = monthOf(on)
	c.sums[key] += home
}

func (c *cells) answer() *homev1.GetIncomeExpensesResponse {
	answer := &homev1.GetIncomeExpensesResponse{LeftOut: currenciesNamed(sortedKeys(c.leftOut))}
	for key, cents := range c.sums {
		cell := &homev1.ReportCell{Month: key.month, Section: key.section, AmountCents: cents}
		if key.categoryID != "" {
			cell.CategoryId = proto.String(key.categoryID)
		}
		if key.accountID != "" {
			cell.AccountId = proto.String(key.accountID)
		}
		answer.Cells = append(answer.Cells, cell)
	}
	return answer
}

func (c *cells) addTransactions(reimbursed map[string]int64) {
	for _, t := range c.ledger.transactions {
		if t.AmountCents == nil {
			continue
		}
		key := cellKey{section: homev1.ReportCell_SECTION_INCOME}
		if t.Type == "expense" {
			key.section = homev1.ReportCell_SECTION_EXPENSES
		}
		if t.CategoryID != nil {
			key.categoryID = *t.CategoryID
		}
		c.add(t.HappenedOn, key, *t.AmountCents-reimbursed[t.ID], c.ledger.accountByID[t.AccountID].Currency)
	}
}

// sides has the accounts of a transfer. One that isn't set has an empty id.
func (l *ledger) sides(t db.Transfer) (from, to db.Account) {
	if t.FromAccountID != nil {
		from = l.accountByID[*t.FromAccountID]
	}
	if t.ToAccountID != nil {
		to = l.accountByID[*t.ToAccountID]
	}
	return from, to
}

// lost is a transfer's fee or interest: what didn't arrive, if that's in the same currency.
func (l *ledger) lost(t db.Transfer) int64 {
	from, to := l.sides(t)
	isExchange := from.ID != "" && to.ID != "" && from.Currency != to.Currency
	if isExchange || t.SentCents == nil || t.ReceivedCents == nil {
		return 0
	}
	return *t.SentCents - *t.ReceivedCents
}

func (c *cells) addTransferFee(t db.Transfer) {
	from, to := c.ledger.sides(t)
	payer := from
	if payer.ID == "" {
		payer = to
	}
	key := cellKey{section: homev1.ReportCell_SECTION_TRANSFER_FEES, accountID: payer.ID}
	c.add(t.SentOn, key, c.ledger.lost(t), payer.Currency)
}

func (l *ledger) net() *homev1.GetIncomeExpensesResponse {
	c := l.cells()
	reimbursed := map[string]int64{}
	for _, link := range l.links {
		reimbursed[link.ExpenseID] += link.AmountCents
		reimbursed[link.DepositID] += link.AmountCents
	}
	c.addTransactions(reimbursed)
	for _, t := range l.transfers {
		if _, to := l.sides(t); isLoan(to.Type) {
			c.add(t.SentOn, cellKey{section: homev1.ReportCell_SECTION_LOAN_INTEREST, accountID: to.ID}, l.lost(t), to.Currency)
		} else {
			c.addTransferFee(t)
		}
	}
	for _, t := range l.trades {
		if !isComplete(t) {
			continue
		}
		key := cellKey{section: homev1.ReportCell_SECTION_TRADING_FEES, accountID: t.AccountID}
		c.add(t.TradedOn, key, t.FeeCents, l.accountByID[t.AccountID].Currency)
	}
	return c.answer()
}

func (l *ledger) cashflow() *homev1.GetIncomeExpensesResponse {
	c := l.cells()
	c.addTransactions(nil)
	for _, t := range l.transfers {
		from, to := l.sides(t)
		loanPayment := homev1.ReportCell_SECTION_LOAN_PAYMENTS
		if isLoan(to.Type) {
			sentIn := from.Currency
			if from.ID == "" {
				sentIn = to.Currency
			}
			if t.SentCents != nil {
				c.add(t.SentOn, cellKey{section: loanPayment, accountID: to.ID}, *t.SentCents, sentIn)
			} else if t.ReceivedCents != nil {
				c.add(t.SentOn, cellKey{section: loanPayment, accountID: to.ID}, *t.ReceivedCents, to.Currency)
			}
		}
		if isLoan(from.Type) {
			if received, ok := l.received(t); ok && to.ID != "" {
				c.add(t.SentOn, cellKey{section: loanPayment, accountID: from.ID}, -received, to.Currency)
			} else if t.SentCents != nil {
				c.add(t.SentOn, cellKey{section: loanPayment, accountID: from.ID}, -*t.SentCents, from.Currency)
			}
		}
		if !isLoan(from.Type) && !isLoan(to.Type) {
			c.addTransferFee(t)
		}
	}
	for _, t := range l.trades {
		if !isComplete(t) {
			continue
		}
		spent := t.FeeCents + signed(t.Side, worth(*t.SharesE8, *t.PriceE8))
		key := cellKey{section: homev1.ReportCell_SECTION_STOCK_TRADES, accountID: t.AccountID}
		c.add(t.TradedOn, key, spent, l.accountByID[t.AccountID].Currency)
	}
	return c.answer()
}
