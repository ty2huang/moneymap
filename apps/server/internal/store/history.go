package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"reflect"
	"slices"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	typeTransaction       = "transaction"
	typeReimbursement     = "reimbursement"
	typeAccount           = "account"
	typeCategory          = "category"
	typeHouseholdSettings = "household_settings"
	typeMemberSettings    = "member_settings"
	typeTransfer          = "transfer"
	typeTrade             = "trade"
	typeSharePrice        = "share_price"
	typeAsset             = "asset"
	typeAssetValue        = "asset_value"
	typeRoomEntry         = "room_entry"
)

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

func difference(before, after fields) (was, is fields) {
	was, is = fields{}, fields{}
	for name, value := range after {
		if name != "version" && !reflect.DeepEqual(before[name], value) {
			was[name], is[name] = before[name], value
		}
	}
	return was, is
}

func (f fields) record(recordType string) (*homev1.Record, error) {
	data, err := json.Marshal(f)
	if err != nil {
		return nil, err
	}
	switch recordType {
	case typeTransaction:
		return readRow(data, always(transactionRecord))
	case typeReimbursement:
		return readRow(data, always(reimbursementRecord))
	case typeAccount:
		return readRow(data, always(accountRecord))
	case typeCategory:
		return readRow(data, always(categoryRecord))
	case typeTransfer:
		return readRow(data, always(transferRecord))
	case typeTrade:
		return readRow(data, always(tradeRecord))
	case typeSharePrice:
		return readRow(data, always(sharePriceRecord))
	case typeAsset:
		return readRow(data, always(assetRecord))
	case typeAssetValue:
		return readRow(data, always(assetValueRecord))
	case typeRoomEntry:
		return readRow(data, roomEntryRecord)
	case typeHouseholdSettings:
		return readRow(data, householdRecord)
	case typeMemberSettings:
		return readRow(data, memberSettingsRecord)
	}
	return nil, fmt.Errorf("unknown record type %q in the history", recordType)
}

func readRow[Row any](data []byte, record func(Row) (*homev1.Record, error)) (*homev1.Record, error) {
	var row Row
	if err := json.Unmarshal(data, &row); err != nil {
		return nil, err
	}
	return record(row)
}

func changeSetsSince(ctx context.Context, q *db.Queries, seq int64) ([]*homev1.ChangeSet, error) {
	rows, err := q.ListChangeSetsSince(ctx, seq)
	if err != nil {
		return nil, err
	}
	changes, err := q.ListChangesSinceNewestFirst(ctx, seq)
	if err != nil {
		return nil, err
	}
	return rebuild(ctx, q, rows, changes)
}

func changeSetOfCommit(ctx context.Context, q *db.Queries, commitID string) (*homev1.ChangeSet, error) {
	row, err := q.GetChangeSetOfCommit(ctx, commitID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	changes, err := q.ListLaterChangesToSameRecords(ctx, row.Seq)
	if err != nil {
		return nil, err
	}
	sets, err := rebuild(ctx, q, []db.ListChangeSetsSinceRow{db.ListChangeSetsSinceRow(row)}, changes)
	if err != nil {
		return nil, err
	}
	return sets[0], nil
}

// rebuild must return exactly what was sent live. changes must be newest first, and include every later change to the
// same records, even those from sets that aren't wanted.
func rebuild(ctx context.Context, q *db.Queries, rows []db.ListChangeSetsSinceRow, changes []db.Change) ([]*homev1.ChangeSet, error) {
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

	past := newPast(q)
	for _, change := range changes {
		before, after, err := past.takeBack(ctx, change)
		if err != nil {
			return nil, err
		}
		if set := bySeq[change.Seq]; set != nil {
			state := after
			if state == nil {
				state = before
			}
			record, err := state.record(change.RecordType)
			if err != nil {
				return nil, err
			}
			set.Changes = append(set.Changes, &homev1.RecordChange{Operation: operations[change.Operation], Record: record})
		}
	}
	for _, set := range sets {
		slices.Reverse(set.Changes)
	}
	return sets, nil
}

type recordKey struct{ recordType, id string }

// past works out how records were. The history only has the fields that changed, so this starts from the records as they
// are now and takes changes back, one at a time.
type past struct {
	q      *db.Queries
	states map[recordKey]fields
}

func newPast(q *db.Queries) *past { return &past{q: q, states: map[recordKey]fields{}} }

// takeBack returns a record as it was before and after a change, or nil for when there was none. Changes to the same
// record must come newest first, without leaving any out. The version in before is only right for a delete.
func (p *past) takeBack(ctx context.Context, change db.Change) (before, after fields, err error) {
	key := recordKey{change.RecordType, change.RecordID}
	var was fields
	if change.Before != nil {
		if was, err = parseFields([]byte(*change.Before)); err != nil {
			return nil, nil, err
		}
	}
	if change.Operation == "delete" {
		p.states[key] = was
		return was, nil, nil
	}
	if after = p.states[key]; after == nil {
		if after, err = currentFields(ctx, p.q, change.RecordType, change.RecordID); err != nil {
			return nil, nil, err
		}
	}
	after["version"] = change.Seq
	if change.Operation == "create" {
		delete(p.states, key)
		return nil, after, nil
	}
	before = maps.Clone(after)
	maps.Copy(before, was)
	p.states[key] = before
	return before, after, nil
}

func currentFields(ctx context.Context, q *db.Queries, recordType, id string) (fields, error) {
	var row any
	var err error
	switch recordType {
	case typeTransaction:
		row, err = q.GetTransaction(ctx, id)
	case typeReimbursement:
		row, err = q.GetReimbursement(ctx, id)
	case typeAccount:
		row, err = q.GetAccount(ctx, id)
	case typeCategory:
		row, err = q.GetCategory(ctx, id)
	case typeTransfer:
		row, err = q.GetTransfer(ctx, id)
	case typeTrade:
		row, err = q.GetTrade(ctx, id)
	case typeSharePrice:
		row, err = q.GetSharePrice(ctx, id)
	case typeAsset:
		row, err = q.GetAsset(ctx, id)
	case typeAssetValue:
		row, err = q.GetAssetValue(ctx, id)
	case typeRoomEntry:
		row, err = q.GetRoomEntry(ctx, id)
	case typeHouseholdSettings:
		row, err = q.GetHousehold(ctx)
	case typeMemberSettings:
		row, err = q.GetMemberSettings(ctx, id)
	default:
		return nil, errors.New("unknown record type " + recordType)
	}
	if err != nil {
		return nil, err
	}
	return fieldsOf(row)
}
