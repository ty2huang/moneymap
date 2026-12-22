package store

import (
	"context"
	"database/sql"
	"errors"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (e *edit) applyReimbursement(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	id, wanted := change.GetRecord().GetId(), change.GetRecord().GetReimbursement()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	row, err := e.q.GetReimbursement(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	switch change.GetOperation() {
	case homev1.Operation_OPERATION_CREATE:
		if exists {
			return problem(homev1.Error_CODE_INVALID, "id"), nil
		}
		next := db.Reimbursement{
			ID: id, ExpenseID: wanted.GetExpenseId(), DepositID: wanted.GetDepositId(), AmountCents: wanted.GetAmountCents(),
			Version: e.seq,
		}
		expense, linked, problems, err := e.checkReimbursement(ctx, next)
		if len(problems) > 0 || err != nil {
			return problems, err
		}
		if err := e.q.InsertReimbursement(ctx, db.InsertReimbursementParams(next)); err != nil {
			return nil, err
		}
		if err := e.remember(typeReimbursement, "create", reimbursementRecord(next), nil, next); err != nil {
			return nil, err
		}
		return nil, e.raiseReimbursable(ctx, expense, linked)

	case homev1.Operation_OPERATION_UPDATE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		names := change.GetFields().GetPaths()
		current := reimbursementRecord(row).GetReimbursement()
		merged := proto.Clone(current).(*homev1.Reimbursement)
		if problems := merge(merged, wanted, names); len(problems) > 0 {
			return problems, nil
		}
		if problems := checkExpected(change, current, names); len(problems) > 0 {
			return problems, nil
		}
		// To link something else, delete this one and add another.
		if merged.GetExpenseId() != row.ExpenseID {
			return problem(homev1.Error_CODE_READ_ONLY, "expense_id"), nil
		}
		if merged.GetDepositId() != row.DepositID {
			return problem(homev1.Error_CODE_READ_ONLY, "deposit_id"), nil
		}
		if merged.GetAmountCents() == row.AmountCents {
			return nil, nil
		}
		next := row
		next.AmountCents, next.Version = merged.GetAmountCents(), e.seq
		expense, linked, problems, err := e.checkReimbursement(ctx, next)
		if len(problems) > 0 || err != nil {
			return problems, err
		}
		if err := e.q.UpdateReimbursement(ctx, db.UpdateReimbursementParams{
			AmountCents: next.AmountCents, Version: next.Version, ID: id,
		}); err != nil {
			return nil, err
		}
		if err := e.remember(typeReimbursement, "update", reimbursementRecord(next), row, next); err != nil {
			return nil, err
		}
		return nil, e.raiseReimbursable(ctx, expense, linked)

	case homev1.Operation_OPERATION_DELETE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		if problems := checkExpected(change, reimbursementRecord(row).GetReimbursement(), nil); len(problems) > 0 {
			return problems, nil
		}
		return nil, e.deleteReimbursement(ctx, row)
	}
	return problem(homev1.Error_CODE_INVALID, "operation"), nil
}

func (e *edit) deleteReimbursement(ctx context.Context, row db.Reimbursement) error {
	if err := e.q.DeleteReimbursement(ctx, row.ID); err != nil {
		return err
	}
	return e.remember(typeReimbursement, "delete", reimbursementRecord(row), row, nil)
}

// checkReimbursement returns the rules a link breaks. If it's fine, it returns the expense and how much of it would then
// be linked in all.
func (e *edit) checkReimbursement(ctx context.Context, link db.Reimbursement) (expense db.Transaction, linked int64, problems []*homev1.Error, err error) {
	fail := func(problems []*homev1.Error) (db.Transaction, int64, []*homev1.Error, error) {
		return db.Transaction{}, 0, problems, nil
	}
	if link.AmountCents <= 0 || link.AmountCents > maxCents {
		return fail(problem(homev1.Error_CODE_INVALID, "amount_cents"))
	}

	sides := []struct{ id, field, flow string }{
		{link.ExpenseID, "expense_id", "expense"},
		{link.DepositID, "deposit_id", "income"},
	}
	currencies := make([]string, len(sides))
	for i, side := range sides {
		if side.id == "" {
			return fail(problem(homev1.Error_CODE_REQUIRED, side.field))
		}
		t, err := e.q.GetTransaction(ctx, side.id)
		if errors.Is(err, sql.ErrNoRows) {
			return fail(problem(homev1.Error_CODE_NOT_FOUND, side.field))
		}
		if err != nil {
			return db.Transaction{}, 0, nil, err
		}
		if t.Type != side.flow {
			return fail(problem(homev1.Error_CODE_INVALID, side.field))
		}
		if currencies[i], err = e.q.GetAccountCurrency(ctx, t.AccountID); err != nil {
			return db.Transaction{}, 0, nil, err
		}
		links, err := e.q.ListLinksOf(ctx, t.ID)
		if err != nil {
			return db.Transaction{}, 0, nil, err
		}
		for _, other := range links {
			if other.ID != link.ID && other.ExpenseID == link.ExpenseID && other.DepositID == link.DepositID {
				return fail([]*homev1.Error{{Code: homev1.Error_CODE_INVALID, Field: side.field, RelatedId: other.ID}})
			}
		}
		var amount int64
		if t.AmountCents != nil {
			amount = *t.AmountCents
		}
		others := total(links, link.ID)
		if free := amount - others; link.AmountCents > free {
			return fail(limited(homev1.Error_CODE_LINK_TOO_HIGH, "amount_cents", free, t.ID))
		}
		if i == 0 {
			expense, linked = t, others+link.AmountCents
		}
	}
	if currencies[0] != currencies[1] {
		return fail(problem(homev1.Error_CODE_CURRENCY_MISMATCH, "deposit_id"))
	}
	return expense, linked, nil, nil
}

// raiseReimbursable marks more of an expense as reimbursable when more has been paid back than was expected.
func (e *edit) raiseReimbursable(ctx context.Context, expense db.Transaction, linked int64) error {
	next := expense
	next.ReimbursableCents = max(expense.ReimbursableCents, linked)
	return e.updateTransaction(ctx, expense, next)
}

// total adds up links, leaving out the one with the id except.
func total(links []db.Reimbursement, except string) (sum int64) {
	for _, link := range links {
		if link.ID != except {
			sum += link.AmountCents
		}
	}
	return sum
}
