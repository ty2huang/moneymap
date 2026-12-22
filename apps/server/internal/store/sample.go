package store

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const sampleMonths = 16

// AddSample fills an empty household with made-up accounts and about 16 months of transactions, as if m had entered
// them. If there are accounts already, it changes nothing and returns false.
func (s *Store) AddSample(ctx context.Context, m member.Member) (bool, error) {
	if err := s.check(m); err != nil {
		return false, err
	}
	today := s.now().In(s.location)
	start := time.Date(today.Year(), today.Month()-sampleMonths+1, 1, 0, 0, 0, 0, time.UTC)

	account := func(name, kind, currency, last4 string, balance int64) db.InsertAccountParams {
		return db.InsertAccountParams{
			ID: newID(), Name: name, Type: kind, Currency: currency, Institution: "Sample Bank", Last4: last4,
			StartOn: start.Format(time.DateOnly), StartBalanceCents: balance,
		}
	}
	chequing := account("Everyday Chequing", "chequing", "CAD", "0001", 4_812_37)
	savings := account("Rainy Day Savings", "savings", "CAD", "0002", 18_250_00)
	usd := account("US Dollar Savings", "savings", "USD", "0003", 2_400_00)
	visa := account("Cash Back Card", "credit_card", "CAD", "0004", 1_284_19)
	limit, rate := int64(15_000_00), int64(20_990)
	visa.CreditLimitCents, visa.InterestRateE3 = &limit, &rate

	added := false
	err := s.inTx(ctx, func(q *db.Queries) error {
		accounts, err := q.ListAccounts(ctx)
		if err != nil || len(accounts) > 0 {
			return err
		}
		for _, a := range []db.InsertAccountParams{chequing, savings, usd, visa} {
			if err := q.InsertAccount(ctx, a); err != nil {
				return err
			}
		}
		added = true
		return nil
	})
	if err != nil || !added {
		return false, err
	}

	// Amounts change a little from month to month, by up to vary cents.
	monthly := []struct {
		day                                   int
		account, payee, category, description string
		cents, vary                           int64
	}{
		{1, chequing.ID, "Birchwood Property Management", "housing.rent", "", 1_950_00, 0},
		{3, visa.ID, "Tunestream", "entertainment.streaming-and-subscriptions", "Family plan", 20_99, 0},
		{4, visa.ID, "Greenleaf Market", "food-and-drink.groceries", "", 112_40, 60_00},
		{5, chequing.ID, "City Hydro", "utilities.electricity", "", 84_10, 45_00},
		{7, visa.ID, "Corner Coffee", "food-and-drink.coffee-shops", "", 6_45, 4_00},
		{9, visa.ID, "Northway Fuel", "transportation.fuel", "", 48_20, 25_00},
		{11, visa.ID, "Greenleaf Market", "food-and-drink.groceries", "", 96_15, 70_00},
		{12, visa.ID, "Lakeside Internet", "utilities.internet", "", 79_66, 0},
		{13, usd.ID, "Cloud Notes", "entertainment.streaming-and-subscriptions", "Yearly plan, billed monthly", 9_99, 0},
		{14, chequing.ID, "Northwind Consulting", "income.employment.salary", "Jordan’s pay", 2_915_40, 0},
		{15, visa.ID, "Noodle House", "food-and-drink.restaurants", "", 42_80, 38_00},
		{17, chequing.ID, "Maple Mutual", "transportation.car-insurance", "", 142_30, 0},
		{18, visa.ID, "Greenleaf Market", "food-and-drink.groceries", "", 121_75, 55_00},
		{20, chequing.ID, "Harbour Health Centre", "income.employment.salary", "Sam’s pay", 2_340_75, 0},
		{22, visa.ID, "Elm Street Pharmacy", "health.prescriptions", "", 18_60, 22_00},
		{24, visa.ID, "Paper & Pine", "", "", 31_25, 40_00},
		{26, visa.ID, "Greenleaf Market", "food-and-drink.groceries", "", 104_90, 65_00},
		{28, chequing.ID, "Northwind Consulting", "income.employment.salary", "Jordan’s pay", 2_915_40, 0},
		{28, savings.ID, "Sample Bank", "income.investments.interest", "", 34_75, 6_00},
	}

	incomes := map[string]bool{"income.employment.salary": true, "income.investments.interest": true, "income.refunds.expense-reimbursement": true}
	var changes []*homev1.Change
	add := func(date time.Time, account, payee, category, description string, cents, reimbursable int64) string {
		id := newID()
		t := &homev1.Transaction{
			HappenedOn: date.Format(time.DateOnly), Type: homev1.Flow_FLOW_EXPENSE, AccountId: account, Payee: payee,
			Description: description, ReimbursableCents: reimbursable,
		}
		if cents > 0 {
			t.AmountCents = &cents
		}
		if category != "" {
			t.CategoryId = &category
		}
		if incomes[category] {
			t.Type = homev1.Flow_FLOW_INCOME
		}
		changes = append(changes, &homev1.Change{
			Operation: homev1.Operation_OPERATION_CREATE,
			Record:    &homev1.Record{Id: id, Kind: &homev1.Record_Transaction{Transaction: t}},
		})
		return id
	}
	link := func(expense, deposit string, cents int64) {
		changes = append(changes, &homev1.Change{
			Operation: homev1.Operation_OPERATION_CREATE,
			Record: &homev1.Record{Id: newID(), Kind: &homev1.Record_Reimbursement{Reimbursement: &homev1.Reimbursement{
				ExpenseId: expense, DepositId: deposit, AmountCents: cents,
			}}},
		})
	}

	lastDay := time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, time.UTC)
	for month := range sampleMonths {
		for i, row := range monthly {
			date := start.AddDate(0, month, row.day-1)
			if date.After(lastDay) {
				continue
			}
			cents := row.cents
			if row.vary > 0 {
				cents += int64(month*7919+i*104729) % row.vary
			}
			add(date, row.account, row.payee, row.category, row.description, cents, 0)
		}
	}
	// One of each stage of being paid back: in full, in part and not at all. And one that isn't filled in yet.
	daysAgo := func(n int) time.Time { return lastDay.AddDate(0, 0, -n) }
	tickets := add(daysAgo(30), visa.ID, "Harbour Concert Hall", "entertainment.events-and-outings", "Four tickets", 340_00, 255_00)
	hotel := add(daysAgo(24), visa.ID, "Lakeview Inn", "travel.hotels", "Work trip", 412_60, 412_60)
	add(daysAgo(6), visa.ID, "Noodle House", "food-and-drink.restaurants", "Team lunch", 128_40, 96_30)
	paidBack := add(daysAgo(20), chequing.ID, "Alex Chen", "income.refunds.expense-reimbursement", "Concert tickets", 255_00, 0)
	part := add(daysAgo(10), chequing.ID, "Northwind Consulting", "income.refunds.expense-reimbursement", "Travel claim", 200_00, 0)
	link(tickets, paidBack, 255_00)
	link(hotel, part, 200_00)
	add(daysAgo(0), visa.ID, "Corner Coffee", "", "", 0, 0)

	response, err := s.Commit(ctx, m, &homev1.CommitRequest{CommitId: newID(), Changes: changes, AllOrNothing: true})
	if err != nil {
		return false, err
	}
	for i, result := range response.GetResults() {
		if !result.GetSaved() && len(result.GetErrors()) > 0 {
			return false, errors.Join(errors.New("the sample breaks a rule"), fmt.Errorf("%v: %v", changes[i], result.GetErrors()))
		}
	}
	return true, nil
}
