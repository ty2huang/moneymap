package store

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	maxName       = 200
	maxUserID     = 200
	maxInterestE3 = 100_000
)

var (
	last4Digits = regexp.MustCompile(`^([0-9]{4})?$`)
	loanTypes   = []string{"mortgage", "line_of_credit", "auto_loan", "student_loan", "personal_loan"}
)

const creditCard = "credit_card"

func isLoan(accountType string) bool { return slices.Contains(loanTypes, accountType) }

func isOwed(accountType string) bool {
	return accountType == creditCard || isLoan(accountType)
}

func (e *edit) applyAccount(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	id, wanted := change.GetRecord().GetId(), change.GetRecord().GetAccount()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	row, err := e.q.GetAccount(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	switch change.GetOperation() {
	case homev1.Operation_OPERATION_CREATE:
		if exists {
			return problem(homev1.Error_CODE_INVALID, "id"), nil
		}
		next := accountRow(id, wanted)
		if problems, err := e.checkAccount(ctx, nil, &next, nil); len(problems) > 0 || err != nil {
			return problems, err
		}
		next.Version = e.seq
		if err := e.q.InsertAccount(ctx, db.InsertAccountParams(next)); err != nil {
			return nil, err
		}
		e.log("added", typeAccount, next.Name, "")
		return nil, e.remember(typeAccount, "create", accountRecord(next), nil, next)

	case homev1.Operation_OPERATION_UPDATE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		merged, problems := updated(change, accountRecord(row).GetAccount(), wanted)
		if len(problems) > 0 {
			return problems, nil
		}
		next := accountRow(id, merged)
		if problems, err := e.checkAccount(ctx, &row, &next, change.GetFields().GetPaths()); len(problems) > 0 || err != nil {
			return problems, err
		}
		if problems, err := e.checkAccountUses(ctx, row, next); len(problems) > 0 || err != nil {
			return problems, err
		}
		return nil, e.updateAccount(ctx, row, next)

	case homev1.Operation_OPERATION_DELETE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		if problems := checkExpected(change, accountRecord(row).GetAccount(), nil); len(problems) > 0 {
			return problems, nil
		}
		if row.DisabledOn == nil {
			return problem(homev1.Error_CODE_ACCOUNT_ACTIVE, "id"), nil
		}
		return nil, e.deleteAccount(ctx, row)
	}
	return problem(homev1.Error_CODE_INVALID, "operation"), nil
}

func (e *edit) updateAccount(ctx context.Context, before, next db.Account) error {
	next.Version = before.Version
	if reflect.DeepEqual(before, next) {
		return nil
	}
	next.Version = e.seq
	if err := e.q.UpdateAccount(ctx, db.UpdateAccountParams{
		Name: next.Name, Type: next.Type, Institution: next.Institution, Last4: next.Last4, OwnerUserID: next.OwnerUserID,
		StartOn: next.StartOn, StartBalanceCents: next.StartBalanceCents, CreditLimitCents: next.CreditLimitCents,
		InterestRateE3: next.InterestRateE3, DisabledOn: next.DisabledOn, Version: next.Version, ID: next.ID,
	}); err != nil {
		return err
	}
	action := "edited"
	if before.DisabledOn == nil && next.DisabledOn != nil {
		action = "disabled"
	} else if before.DisabledOn != nil && next.DisabledOn == nil {
		action = "enabled"
	}
	e.log(action, typeAccount, next.Name, "")
	return e.remember(typeAccount, "update", accountRecord(next), before, next)
}

func (e *edit) deleteAccount(ctx context.Context, row db.Account) error {
	transactions, err := e.q.ListTransactionsOfAccount(ctx, row.ID)
	if err != nil {
		return err
	}
	for _, t := range transactions {
		if err := e.deleteTransaction(ctx, t); err != nil {
			return err
		}
	}
	transfers, err := e.q.ListTransfersOfAccount(ctx, &row.ID)
	if err != nil {
		return err
	}
	for _, t := range transfers {
		if err := removeKind(ctx, e, e.transfers(), t); err != nil {
			return err
		}
	}
	trades, err := e.q.ListTradesOfAccount(ctx, row.ID)
	if err != nil {
		return err
	}
	for _, t := range trades {
		if err := removeKind(ctx, e, e.trades(), t); err != nil {
			return err
		}
	}
	assets, err := e.q.ListAssetsOfAccount(ctx, &row.ID)
	if err != nil {
		return err
	}
	for _, asset := range assets {
		unlinked := asset
		unlinked.LinkedAccountID = nil
		if err := updateKind(ctx, e, e.assets(), asset, unlinked); err != nil {
			return err
		}
	}
	if err := e.q.DeleteAccount(ctx, row.ID); err != nil {
		return err
	}
	e.log("deleted", typeAccount, row.Name, "")
	return e.remember(typeAccount, "delete", accountRecord(row), row, nil)
}

func (e *edit) checkAccountUses(ctx context.Context, before, next db.Account) ([]*homev1.Error, error) {
	if before.Type == next.Type {
		return nil, nil
	}
	if !slices.Contains(investmentTypes, next.Type) {
		trades, err := e.q.ListTradesOfAccount(ctx, next.ID)
		if len(trades) > 0 || err != nil {
			return problem(homev1.Error_CODE_INVALID, "type"), err
		}
	}
	if !slices.Contains(loanTypes, next.Type) {
		assets, err := e.q.ListAssetsOfAccount(ctx, &next.ID)
		if len(assets) > 0 || err != nil {
			return problem(homev1.Error_CODE_INVALID, "type"), err
		}
	}
	return nil, nil
}

func (e *edit) checkAccount(ctx context.Context, before, next *db.Account, names []string) ([]*homev1.Error, error) {
	isGiven := func(name string) bool { return before == nil || slices.Contains(names, name) }
	var problems []*homev1.Error
	add := func(bad bool, code homev1.Error_Code, field string) {
		if bad {
			problems = append(problems, problem(code, field)...)
		}
	}
	invalid := homev1.Error_CODE_INVALID

	if next.Type == "" {
		return problem(homev1.Error_CODE_REQUIRED, "type"), nil
	}
	if next.Type != creditCard && !isGiven("credit_limit_cents") {
		next.CreditLimitCents = nil
	}
	if !isOwed(next.Type) && !isGiven("interest_rate_e3") {
		next.InterestRateE3 = nil
	}

	add(next.Name == "", homev1.Error_CODE_REQUIRED, "name")
	add(utf8.RuneCountInString(next.Name) > maxName, invalid, "name")
	add(next.Currency == "", homev1.Error_CODE_REQUIRED, "currency")
	add(before != nil && next.Currency != before.Currency, homev1.Error_CODE_READ_ONLY, "currency")
	add(utf8.RuneCountInString(next.Institution) > maxName, invalid, "institution")
	add(!last4Digits.MatchString(next.Last4), invalid, "last4")
	add(next.OwnerUserID != nil && (*next.OwnerUserID == "" || len(*next.OwnerUserID) > maxUserID), invalid, "owner_user_id")
	// Joint ones from before this was checked can still be renamed, disabled and so on.
	isJointPlan := plans[next.Type] != homev1.Plan_PLAN_UNSPECIFIED && next.OwnerUserID == nil
	add(isJointPlan && !e.allowsJointPlans && (isGiven("type") || isGiven("owner_user_id")), homev1.Error_CODE_REQUIRED, "owner_user_id")

	// Only a date that's being set has to be in the past, because moving the household west can put today before one
	// that was fine.
	if next.StartOn == "" {
		add(true, homev1.Error_CODE_REQUIRED, "start_on")
	} else if isGiven("start_on") {
		add(!isDate(next.StartOn) || next.StartOn > e.today, invalid, "start_on")
	}
	if next.DisabledOn != nil && isGiven("disabled_on") {
		add(!isDate(*next.DisabledOn) || *next.DisabledOn > e.today, invalid, "disabled_on")
	}

	least := int64(-maxCents)
	if isOwed(next.Type) {
		least = 0
	}
	add(next.StartBalanceCents < least || next.StartBalanceCents > maxCents, invalid, "start_balance_cents")
	if limit := next.CreditLimitCents; limit != nil {
		add(next.Type != creditCard || *limit < 0 || *limit > maxCents, invalid, "credit_limit_cents")
	}
	if rate := next.InterestRateE3; rate != nil {
		add(!isOwed(next.Type) || *rate < 0 || *rate > maxInterestE3, invalid, "interest_rate_e3")
	}

	// Older households can have duplicate names. Keep unrelated edits possible until someone renames them.
	if len(problems) > 0 || (before != nil && before.Name == next.Name) {
		return problems, nil
	}
	accounts, err := e.q.ListAccounts(ctx)
	if err != nil {
		return nil, err
	}
	for _, other := range accounts {
		if other.ID != next.ID && strings.EqualFold(strings.TrimSpace(other.Name), next.Name) {
			return []*homev1.Error{{Code: homev1.Error_CODE_DUPLICATE_NAME, Field: "name", RelatedId: other.ID}}, nil
		}
	}
	return nil, nil
}
