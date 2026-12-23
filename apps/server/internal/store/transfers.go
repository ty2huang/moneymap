package store

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (e *edit) transfers() kind[db.Transfer, *homev1.Transfer] {
	return kind[db.Transfer, *homev1.Transfer]{
		name:    typeTransfer,
		message: (*homev1.Record).GetTransfer,
		record:  always(transferRecord),
		row:     transferRow,
		version: func(t *db.Transfer) *int64 { return &t.Version },
		get:     e.q.GetTransfer,
		insert: func(ctx context.Context, t db.Transfer) error {
			return e.q.InsertTransfer(ctx, db.InsertTransferParams(t))
		},
		update: func(ctx context.Context, t db.Transfer) error {
			return e.q.UpdateTransfer(ctx, db.UpdateTransferParams{
				SentOn: t.SentOn, ReceivedOn: t.ReceivedOn, FromAccountID: t.FromAccountID, ToAccountID: t.ToAccountID,
				SentCents: t.SentCents, ReceivedCents: t.ReceivedCents, Description: t.Description, Version: t.Version, ID: t.ID,
			})
		},
		remove: func(ctx context.Context, t db.Transfer) error { return e.q.DeleteTransfer(ctx, t.ID) },
		check:  e.checkTransfer,
		noted:  func(action string, _ db.Transfer) { e.count(action, typeTransfer) },
	}
}

func (e *edit) checkTransfer(ctx context.Context, before, next *db.Transfer, _ []string) ([]*homev1.Error, error) {
	var found problems
	found.addDate(next.SentOn, "sent_on")
	found.addDate(next.ReceivedOn, "received_on")
	sent, received := next.SentCents, next.ReceivedCents
	found.add(sent != nil && (*sent <= 0 || *sent > maxCents), homev1.Error_CODE_INVALID, "sent_cents")
	found.add(received != nil && (*received < 0 || *received > maxCents), homev1.Error_CODE_INVALID, "received_cents")
	found.add(utf8.RuneCountInString(next.Description) > maxDescription, homev1.Error_CODE_INVALID, "description")
	if len(found) > 0 {
		return found, nil
	}
	if next.ReceivedOn < next.SentOn {
		return problem(homev1.Error_CODE_RECEIVED_BEFORE_SENT, "received_on"), nil
	}

	var from, to db.Account
	var were []*string
	if before != nil {
		were = []*string{before.FromAccountID, before.ToAccountID}
	}
	for _, side := range []struct {
		field   string
		id      *string
		account *db.Account
	}{
		{"from_account_id", next.FromAccountID, &from},
		{"to_account_id", next.ToAccountID, &to},
	} {
		if side.id == nil {
			continue
		}
		account, problems, err := e.usableAccount(ctx, typeTransfer, next.ID, *side.id, side.field, were...)
		if len(problems) > 0 || err != nil {
			return problems, err
		}
		*side.account = account
	}
	if from.ID != "" && from.ID == to.ID {
		return problem(homev1.Error_CODE_SAME_ACCOUNT, "to_account_id"), nil
	}
	isExchange := from.ID != "" && to.ID != "" && from.Currency != to.Currency
	if sent != nil && received != nil && !isExchange && *received > *sent {
		return limited(homev1.Error_CODE_RECEIVED_TOO_HIGH, "received_cents", *sent, ""), nil
	}
	return nil, nil
}

// usableAccount finds the account a record is being put in. A disabled one takes no new records, except those that were
// in it before, so that undoing a delete or a move can put them back. were has the accounts that it's in now, if any.
func (e *edit) usableAccount(
	ctx context.Context, recordType, recordID, accountID, field string, were ...*string,
) (db.Account, []*homev1.Error, error) {
	account, err := e.q.GetAccount(ctx, accountID)
	if errors.Is(err, sql.ErrNoRows) {
		return account, problem(homev1.Error_CODE_NOT_FOUND, field), nil
	}
	if err != nil {
		return account, nil, err
	}
	isInIt := slices.ContainsFunc(were, func(was *string) bool { return was != nil && *was == accountID })
	if account.DisabledOn == nil || isInIt {
		return account, nil, nil
	}
	wasInIt, err := e.q.WasInAccount(ctx, db.WasInAccountParams{RecordType: recordType, ID: recordID, AccountID: accountID})
	if err != nil {
		return account, nil, err
	}
	if wasInIt == 0 {
		return account, problem(homev1.Error_CODE_ACCOUNT_DISABLED, field), nil
	}
	return account, nil, nil
}
