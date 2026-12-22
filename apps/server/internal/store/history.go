package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"reflect"
	"slices"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// What records are called in the history.
const (
	typeTransaction   = "transaction"
	typeReimbursement = "reimbursement"
)

// fields is a row as the history keeps it: column names and values.
type fields map[string]any

func fieldsOf(row any) (fields, error) {
	data, err := json.Marshal(row)
	if err != nil {
		return nil, err
	}
	return parseFields(data)
}

func parseFields(data []byte) (fields, error) {
	var f fields
	return f, json.Unmarshal(data, &f)
}

// difference returns the fields that differ, as they were and as they are. The version always differs, so it's left out.
func difference(before, after fields) (was, is fields) {
	was, is = fields{}, fields{}
	for name, value := range after {
		if name != "version" && !reflect.DeepEqual(before[name], value) {
			was[name], is[name] = before[name], value
		}
	}
	return was, is
}

// record turns the row back into what apps are sent.
func (f fields) record(recordType string) (*homev1.Record, error) {
	data, err := json.Marshal(f)
	if err != nil {
		return nil, err
	}
	switch recordType {
	case typeTransaction:
		var row db.Transaction
		if err := json.Unmarshal(data, &row); err != nil {
			return nil, err
		}
		return transactionRecord(row), nil
	case typeReimbursement:
		var row db.Reimbursement
		if err := json.Unmarshal(data, &row); err != nil {
			return nil, err
		}
		return reimbursementRecord(row), nil
	}
	return nil, fmt.Errorf("unknown record type %q in the history", recordType)
}

// changeSetsSince rebuilds the change sets after seq exactly as they were first sent. The history only keeps the fields
// that changed, so it starts from the records as they are now and takes the changes back one at a time, newest first.
func changeSetsSince(ctx context.Context, q *db.Queries, seq int64) ([]*homev1.ChangeSet, error) {
	rows, err := q.ListChangeSetsSince(ctx, seq)
	if err != nil {
		return nil, err
	}
	sets := make([]*homev1.ChangeSet, len(rows))
	bySeq := make(map[int64]*homev1.ChangeSet, len(rows))
	for i, row := range rows {
		savedAt, err := time.Parse(time.RFC3339Nano, row.SavedAt)
		if err != nil {
			return nil, err
		}
		sets[i] = &homev1.ChangeSet{
			Seq: uint64(row.Seq), CommitId: row.CommitID, UserId: row.UserID, SavedAt: timestamppb.New(savedAt),
		}
		bySeq[row.Seq] = sets[i]
	}

	changes, err := q.ListChangesSinceNewestFirst(ctx, seq)
	if err != nil {
		return nil, err
	}
	type key struct{ recordType, id string }
	states := map[key]fields{}
	for _, change := range changes {
		k := key{change.RecordType, change.RecordID}
		var before fields
		if change.Before != nil {
			if before, err = parseFields([]byte(*change.Before)); err != nil {
				return nil, err
			}
		}

		state := states[k]
		switch change.Operation {
		case "delete":
			state = before
		default:
			if state == nil {
				if state, err = currentFields(ctx, q, change.RecordType, change.RecordID); err != nil {
					return nil, err
				}
			}
			state["version"] = change.Seq
		}
		record, err := state.record(change.RecordType)
		if err != nil {
			return nil, err
		}
		set := bySeq[change.Seq]
		set.Changes = append(set.Changes, &homev1.RecordChange{Operation: operations[change.Operation], Record: record})

		switch change.Operation {
		case "create":
			state = nil
		case "update":
			for name, value := range before {
				state[name] = value
			}
		}
		states[k] = state
	}
	for _, set := range sets {
		slices.Reverse(set.Changes)
	}
	return sets, nil
}

func currentFields(ctx context.Context, q *db.Queries, recordType, id string) (fields, error) {
	switch recordType {
	case typeTransaction:
		row, err := q.GetTransaction(ctx, id)
		if err != nil {
			return nil, err
		}
		return fieldsOf(row)
	case typeReimbursement:
		row, err := q.GetReimbursement(ctx, id)
		if err != nil {
			return nil, err
		}
		return fieldsOf(row)
	}
	return nil, errors.New("unknown record type " + recordType)
}
