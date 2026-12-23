package store

import (
	"context"
	"database/sql"
	"errors"
	"reflect"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// kind says how one kind of record is kept: Row is its row in the database, and M its message in the contract.
type kind[Row any, M proto.Message] struct {
	name    string
	message func(*homev1.Record) M
	record  func(Row) (*homev1.Record, error)
	row     func(id string, message M) Row
	version func(*Row) *int64

	get    func(ctx context.Context, id string) (Row, error)
	insert func(context.Context, Row) error
	update func(context.Context, Row) error
	// remove also deals with the records that depend on it.
	remove func(context.Context, Row) error

	// check can also fill in or correct fields of next. before is nil for a new record, and names are the fields that an
	// update changes.
	check func(ctx context.Context, before, next *Row, names []string) ([]*homev1.Error, error)
	// noted adds what someone did to the activity, but not what followed from it, such as deleting the trades of a deleted
	// account. The action is "added", "edited" or "deleted".
	noted func(action string, row Row)
}

func applyKind[Row any, M proto.Message](
	ctx context.Context, e *edit, change *homev1.Change, k kind[Row, M],
) ([]*homev1.Error, error) {
	id, wanted := change.GetRecord().GetId(), k.message(change.GetRecord())
	if !wanted.ProtoReflect().IsValid() {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	before, err := k.get(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	if change.GetOperation() == homev1.Operation_OPERATION_CREATE {
		if exists {
			return problem(homev1.Error_CODE_INVALID, "id"), nil
		}
		next := k.row(id, wanted)
		if problems, err := k.check(ctx, nil, &next, nil); len(problems) > 0 || err != nil {
			return problems, err
		}
		*k.version(&next) = e.seq
		if err := k.insert(ctx, next); err != nil {
			return nil, err
		}
		k.noted("added", next)
		return nil, rememberKind(e, k, "create", next, nil, next)
	}
	if !exists {
		return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
	}
	record, err := k.record(before)
	if err != nil {
		return nil, err
	}
	current := k.message(record)

	switch change.GetOperation() {
	case homev1.Operation_OPERATION_UPDATE:
		merged, problems := updated(change, current, wanted)
		if len(problems) > 0 {
			return problems, nil
		}
		next := k.row(id, merged)
		if problems, err := k.check(ctx, &before, &next, change.GetFields().GetPaths()); len(problems) > 0 || err != nil {
			return problems, err
		}
		*k.version(&next) = *k.version(&before)
		if reflect.DeepEqual(before, next) {
			return nil, nil
		}
		k.noted("edited", next)
		return nil, updateKind(ctx, e, k, before, next)

	case homev1.Operation_OPERATION_DELETE:
		if problems := checkExpected(change, current, nil); len(problems) > 0 {
			return problems, nil
		}
		k.noted("deleted", before)
		return nil, removeKind(ctx, e, k, before)
	}
	return problem(homev1.Error_CODE_INVALID, "operation"), nil
}

func updateKind[Row any, M proto.Message](ctx context.Context, e *edit, k kind[Row, M], before, next Row) error {
	*k.version(&next) = e.seq
	if err := k.update(ctx, next); err != nil {
		return err
	}
	return rememberKind(e, k, "update", next, before, next)
}

func removeKind[Row any, M proto.Message](ctx context.Context, e *edit, k kind[Row, M], row Row) error {
	if err := k.remove(ctx, row); err != nil {
		return err
	}
	return rememberKind(e, k, "delete", row, row, nil)
}

func rememberKind[Row any, M proto.Message](e *edit, k kind[Row, M], operation string, row Row, before, after any) error {
	record, err := k.record(row)
	if err != nil {
		return err
	}
	return e.remember(k.name, operation, record, before, after)
}

// problems collects every problem with a record's own values.
type problems []*homev1.Error

func (p *problems) add(isBad bool, code homev1.Error_Code, field string) {
	if isBad {
		*p = append(*p, problem(code, field)...)
	}
}

func (p *problems) addPastDate(date, today, field string) {
	p.addDate(date, field)
	p.add(isDate(date) && date > today, homev1.Error_CODE_INVALID, field)
}

func (p *problems) addDate(date, field string) {
	if date == "" {
		p.add(true, homev1.Error_CODE_REQUIRED, field)
	} else {
		p.add(!isDate(date), homev1.Error_CODE_INVALID, field)
	}
}

// always is for records that can't fail to be read from their rows.
func always[Row any](record func(Row) *homev1.Record) func(Row) (*homev1.Record, error) {
	return func(row Row) (*homev1.Record, error) { return record(row), nil }
}
