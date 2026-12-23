package store

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"slices"
	"time"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	// Low enough that the total of hundreds of thousands of rows still fits in an int64.
	maxCents = 10_000_000_000_000

	maxPayee       = 500
	maxDescription = 5000
)

func (e *edit) applyTransaction(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	id, wanted := change.GetRecord().GetId(), change.GetRecord().GetTransaction()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	row, err := e.q.GetTransaction(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	switch change.GetOperation() {
	case homev1.Operation_OPERATION_CREATE:
		if exists {
			return problem(homev1.Error_CODE_INVALID, "id"), nil
		}
		next := transactionRow(id, wanted)
		if problems, err := e.checkTransaction(ctx, nil, &next, nil); len(problems) > 0 || err != nil {
			return problems, err
		}
		next.Version = e.seq
		if err := e.q.InsertTransaction(ctx, db.InsertTransactionParams(next)); err != nil {
			return nil, err
		}
		e.added++
		return nil, e.remember(typeTransaction, "create", transactionRecord(next), nil, next)

	case homev1.Operation_OPERATION_UPDATE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		merged, problems := updated(change, transactionRecord(row).GetTransaction(), wanted)
		if len(problems) > 0 {
			return problems, nil
		}
		next := transactionRow(id, merged)
		if problems, err := e.checkTransaction(ctx, &row, &next, change.GetFields().GetPaths()); len(problems) > 0 || err != nil {
			return problems, err
		}
		return nil, e.updateTransaction(ctx, row, next)

	case homev1.Operation_OPERATION_DELETE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		if problems := checkExpected(change, transactionRecord(row).GetTransaction(), nil); len(problems) > 0 {
			return problems, nil
		}
		e.deleted++
		return nil, e.deleteTransaction(ctx, row)
	}
	return problem(homev1.Error_CODE_INVALID, "operation"), nil
}

func (e *edit) deleteTransaction(ctx context.Context, row db.Transaction) error {
	links, err := e.q.ListLinksOf(ctx, row.ID)
	if err != nil {
		return err
	}
	for _, link := range links {
		if err := e.deleteReimbursement(ctx, link); err != nil {
			return err
		}
	}
	if err := e.q.DeleteTransaction(ctx, row.ID); err != nil {
		return err
	}
	return e.remember(typeTransaction, "delete", transactionRecord(row), row, nil)
}

func (e *edit) updateTransaction(ctx context.Context, before, next db.Transaction) error {
	next.Version = before.Version
	if reflect.DeepEqual(before, next) {
		return nil
	}
	next.Version = e.seq
	if err := e.q.UpdateTransaction(ctx, db.UpdateTransactionParams{
		HappenedOn: next.HappenedOn, Type: next.Type, AccountID: next.AccountID, AmountCents: next.AmountCents,
		Payee: next.Payee, CategoryID: next.CategoryID, Description: next.Description,
		ReimbursableCents: next.ReimbursableCents, Version: next.Version, ID: next.ID,
	}); err != nil {
		return err
	}
	return e.remember(typeTransaction, "update", transactionRecord(next), before, next)
}

func (e *edit) checkTransaction(ctx context.Context, before, next *db.Transaction, names []string) ([]*homev1.Error, error) {
	if problems := checkValues(next); len(problems) > 0 {
		return problems, nil
	}
	account, err := e.q.GetAccount(ctx, next.AccountID)
	if errors.Is(err, sql.ErrNoRows) {
		return problem(homev1.Error_CODE_NOT_FOUND, "account_id"), nil
	}
	if err != nil {
		return nil, err
	}
	if account.DisabledOn != nil && (before == nil || before.AccountID != account.ID) {
		// Undoing a delete or a move puts a transaction back in the account it came from.
		wasInIt, err := e.q.WasTransactionInAccount(ctx, db.WasTransactionInAccountParams{ID: next.ID, AccountID: account.ID})
		if err != nil {
			return nil, err
		}
		if wasInIt == 0 {
			return problem(homev1.Error_CODE_ACCOUNT_DISABLED, "account_id"), nil
		}
	}
	if next.CategoryID != nil {
		flow, err := e.q.GetCategoryType(ctx, *next.CategoryID)
		if errors.Is(err, sql.ErrNoRows) {
			return problem(homev1.Error_CODE_NOT_FOUND, "category_id"), nil
		}
		if err != nil {
			return nil, err
		}
		if flow != next.Type {
			return problem(homev1.Error_CODE_INVALID, "category_id"), nil
		}
	}

	var amount, spent int64
	if next.AmountCents != nil {
		amount = *next.AmountCents
	}
	if next.Type == "expense" {
		spent = amount
	}

	if before != nil {
		links, err := e.q.ListLinksOf(ctx, next.ID)
		if err != nil {
			return nil, err
		}
		if len(links) > 0 {
			was, err := e.q.GetAccountCurrency(ctx, before.AccountID)
			if err != nil {
				return nil, err
			}
			if problems := checkLinked(next, links, was != account.Currency, amount, spent); len(problems) > 0 {
				return problems, nil
			}
		} else if spent == 0 && !slices.Contains(names, "reimbursable_cents") {
			next.ReimbursableCents = 0
		}
	}
	if next.ReimbursableCents > spent {
		if before == nil || slices.Contains(names, "reimbursable_cents") {
			return limited(homev1.Error_CODE_REIMBURSABLE_TOO_HIGH, "reimbursable_cents", spent, ""), nil
		}
		return limited(homev1.Error_CODE_REIMBURSABLE_TOO_HIGH, "amount_cents", next.ReimbursableCents, ""), nil
	}
	return nil, nil
}

func checkLinked(next *db.Transaction, links []db.Reimbursement, newCurrency bool, amount, spent int64) []*homev1.Error {
	linked := total(links, "")
	switch isDeposit := links[0].DepositID == next.ID; {
	case newCurrency:
		return problem(homev1.Error_CODE_CURRENCY_MISMATCH, "account_id")
	case isDeposit && next.Type != "income", !isDeposit && next.Type != "expense":
		return limited(homev1.Error_CODE_ALREADY_LINKED, "type", linked, "")
	case isDeposit && linked > amount, !isDeposit && linked > spent:
		return limited(homev1.Error_CODE_ALREADY_LINKED, "amount_cents", linked, "")
	case !isDeposit && linked > next.ReimbursableCents:
		return limited(homev1.Error_CODE_ALREADY_LINKED, "reimbursable_cents", linked, "")
	}
	return nil
}

func isDate(text string) bool {
	date, err := time.Parse(time.DateOnly, text)
	return err == nil && date.Year() >= 1900
}

func checkValues(t *db.Transaction) []*homev1.Error {
	var problems []*homev1.Error
	add := func(bad bool, code homev1.Error_Code, field string) {
		if bad {
			problems = append(problems, problem(code, field)...)
		}
	}
	if t.HappenedOn == "" {
		add(true, homev1.Error_CODE_REQUIRED, "happened_on")
	} else {
		add(!isDate(t.HappenedOn), homev1.Error_CODE_INVALID, "happened_on")
	}
	add(t.Type == "", homev1.Error_CODE_REQUIRED, "type")
	add(t.AccountID == "", homev1.Error_CODE_REQUIRED, "account_id")
	add(t.AmountCents != nil && (*t.AmountCents <= 0 || *t.AmountCents > maxCents), homev1.Error_CODE_INVALID, "amount_cents")
	add(t.ReimbursableCents < 0, homev1.Error_CODE_INVALID, "reimbursable_cents")
	add(utf8.RuneCountInString(t.Payee) > maxPayee, homev1.Error_CODE_INVALID, "payee")
	add(utf8.RuneCountInString(t.Description) > maxDescription, homev1.Error_CODE_INVALID, "description")
	return problems
}
