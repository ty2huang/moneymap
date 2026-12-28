package store

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const sampleMonths = 16

func (s *Store) AddSample(ctx context.Context, m member.Member) (bool, error) {
	if err := s.check(m); err != nil {
		return false, err
	}
	state, err := s.State(ctx, m)
	if err != nil {
		return false, err
	}
	lastDay, err := time.Parse(time.DateOnly, state.Today)
	if err != nil {
		return false, err
	}
	fastFood, err := s.fastFood(ctx)
	if err != nil {
		return false, err
	}
	start := time.Date(lastDay.Year(), lastDay.Month()-sampleMonths+1, 1, 0, 0, 0, 0, time.UTC)

	var changes []*homev1.Change
	add := func(record *homev1.Record) {
		changes = append(changes, &homev1.Change{Operation: homev1.Operation_OPERATION_CREATE, Record: record})
	}
	account := func(a *homev1.Account) string {
		id := newID()
		if a.Institution == "" {
			a.Institution = "Sample Bank"
		}
		a.StartOn = start.Format(time.DateOnly)
		add(&homev1.Record{Id: id, Kind: &homev1.Record_Account{Account: a}})
		return id
	}
	const cad, usd = homev1.Currency_CURRENCY_CAD, homev1.Currency_CURRENCY_USD
	limit, rate := int64(15_000_00), int32(20_990)
	chequing := account(&homev1.Account{
		Name: "Everyday Chequing", Type: homev1.AccountType_ACCOUNT_TYPE_CHEQUING, Currency: cad, Last4: "0001", StartBalanceCents: 4_812_37,
	})
	savings := account(&homev1.Account{
		Name: "Rainy Day Savings", Type: homev1.AccountType_ACCOUNT_TYPE_SAVINGS, Currency: cad, Last4: "0002", StartBalanceCents: 18_250_00,
	})
	dollars := account(&homev1.Account{
		Name: "US Dollar Savings", Type: homev1.AccountType_ACCOUNT_TYPE_SAVINGS, Currency: usd, Last4: "0003", StartBalanceCents: 2_400_00,
	})
	visa := account(&homev1.Account{
		Name: "Cash Back Card", Type: homev1.AccountType_ACCOUNT_TYPE_CREDIT_CARD, Currency: cad, Last4: "0004", StartBalanceCents: 1_284_19,
		CreditLimitCents: &limit, InterestRateE3: &rate,
	})

	monthly := []struct {
		day                                   int
		account, payee, category, description string
		cents, vary                           int64
	}{
		{1, chequing, "Birchwood Property Management", "housing.rent", "", 1_950_00, 0},
		{3, visa, "Tunestream", "entertainment.streaming-and-subscriptions", "Family plan", 20_99, 0},
		{4, visa, "Greenleaf Market", "food-and-drink.groceries", "", 112_40, 60_00},
		{5, chequing, "City Hydro", "utilities.electricity", "", 84_10, 45_00},
		{7, visa, "Burger Stop", fastFood, "", 6_45, 4_00},
		{9, visa, "Northway Fuel", "transportation.fuel", "", 48_20, 25_00},
		{11, visa, "Greenleaf Market", "food-and-drink.groceries", "", 96_15, 70_00},
		{12, visa, "Lakeside Internet", "utilities.internet", "", 79_66, 0},
		{13, dollars, "Cloud Notes", "entertainment.streaming-and-subscriptions", "Yearly plan, billed monthly", 9_99, 0},
		{14, chequing, "Northwind Consulting", "income.employment.salary", "Jordan’s pay", 2_915_40, 0},
		{15, visa, "Noodle House", "food-and-drink.restaurants", "", 42_80, 38_00},
		{17, chequing, "Maple Mutual", "transportation.car-insurance", "", 142_30, 0},
		{18, visa, "Greenleaf Market", "food-and-drink.groceries", "", 121_75, 55_00},
		{20, chequing, "Harbour Health Centre", "income.employment.salary", "Sam’s pay", 2_340_75, 0},
		{22, visa, "Elm Street Pharmacy", "health.prescriptions", "", 18_60, 22_00},
		{24, visa, "Paper & Pine", "", "", 31_25, 40_00},
		{26, visa, "Greenleaf Market", "food-and-drink.groceries", "", 104_90, 65_00},
		{28, chequing, "Northwind Consulting", "income.employment.salary", "Jordan’s pay", 2_915_40, 0},
		{28, savings, "Sample Bank", "income.investments.interest", "", 34_75, 6_00},
	}

	incomes := map[string]bool{"income.employment.salary": true, "income.investments.interest": true, "income.refunds.expense-reimbursement": true}
	transact := func(date time.Time, account, payee, category, description string, cents, reimbursable int64) string {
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
		add(&homev1.Record{Id: id, Kind: &homev1.Record_Transaction{Transaction: t}})
		return id
	}
	link := func(expense, deposit string, cents int64) {
		add(&homev1.Record{Id: newID(), Kind: &homev1.Record_Reimbursement{Reimbursement: &homev1.Reimbursement{
			ExpenseId: expense, DepositId: deposit, AmountCents: cents,
		}}})
	}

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
			transact(date, row.account, row.payee, row.category, row.description, cents, 0)
		}
	}
	daysAgo := func(n int) time.Time { return lastDay.AddDate(0, 0, -n) }
	tickets := transact(daysAgo(30), visa, "Harbour Concert Hall", "entertainment.events-and-outings", "Four tickets", 340_00, 255_00)
	hotel := transact(daysAgo(24), visa, "Lakeview Inn", "travel.hotels", "Work trip", 412_60, 412_60)
	transact(daysAgo(6), visa, "Noodle House", "food-and-drink.restaurants", "Team lunch", 128_40, 96_30)
	paidBack := transact(daysAgo(20), chequing, "Alex Chen", "income.refunds.expense-reimbursement", "Concert tickets", 255_00, 0)
	part := transact(daysAgo(10), chequing, "Northwind Consulting", "income.refunds.expense-reimbursement", "Travel claim", 200_00, 0)
	link(tickets, paidBack, 255_00)
	link(hotel, part, 200_00)
	transact(daysAgo(0), visa, "Corner Coffee", "", "", 0, 0)

	addSampleInvesting(m.UserID, sampleDays{start: start, last: lastDay}, chequing, savings, visa, add, account)

	added := false
	err = s.inTx(ctx, func(tx *sql.Tx) error {
		accounts, err := db.New(tx).ListAccounts(ctx)
		if err != nil || len(accounts) > 0 {
			return err
		}
		response, err := s.commit(ctx, tx, m, &homev1.CommitRequest{CommitId: newID(), Changes: changes, AllOrNothing: true}, false)
		if err != nil {
			return err
		}
		for i, result := range response.GetResults() {
			if len(result.GetErrors()) > 0 {
				return fmt.Errorf("the sample breaks a rule: %v: %v", changes[i], result.GetErrors())
			}
		}
		added = true
		return nil
	})
	return added && err == nil, err
}

// fastFood is the household's own category instead of the built-in one if it had one before that existed.
func (s *Store) fastFood(ctx context.Context) (string, error) {
	categories, err := db.New(s.sql).ListCategories(ctx)
	if err != nil {
		return "", err
	}
	for _, c := range categories {
		if c.ParentID != nil && *c.ParentID == "food-and-drink" && strings.EqualFold(c.Name, "Fast food") {
			return c.ID, nil
		}
	}
	return "", nil
}
