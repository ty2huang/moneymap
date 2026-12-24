package store

import (
	"cmp"
	"context"
	"database/sql"
	"slices"
	"time"

	"google.golang.org/protobuf/reflect/protoreflect"
	"google.golang.org/protobuf/types/known/timestamppb"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const maxHistoryEntries = 200

// typesWithHistory leaves out members' settings, which only their owner may see.
var typesWithHistory = []string{
	typeTransaction, typeReimbursement, typeAccount, typeCategory, typeHouseholdSettings, typeTransfer, typeTrade,
	typeSharePrice, typeAsset, typeAssetValue, typeRoomEntry,
}

func (s *Store) RecordHistory(ctx context.Context, m member.Member, recordID string) (*homev1.GetRecordHistoryResponse, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	answer := &homev1.GetRecordHistoryResponse{}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		changes, err := changesOf(ctx, q, recordID)
		if err != nil {
			return err
		}
		if len(changes) > maxHistoryEntries {
			changes, answer.HasOlder = changes[:maxHistoryEntries], true
		}
		past := newPast(q)
		for _, change := range changes {
			entry, err := historyEntry(ctx, past, change)
			if err != nil {
				return err
			}
			answer.Entries = append(answer.Entries, entry)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return answer, nil
}

// changesOf lists the newest first, with those of the records that belong to this one. If there are more than
// maxHistoryEntries, it has at least one more than that.
func changesOf(ctx context.Context, q *db.Queries, recordID string) ([]db.ListChangesOfRecordsRow, error) {
	changes, err := q.ListChangesOfRecords(ctx, db.ListChangesOfRecordsParams{
		RecordTypes: typesWithHistory, RecordIds: []string{recordID}, Limit: maxHistoryEntries + 1,
	})
	if err != nil || len(changes) == 0 {
		return nil, err
	}
	var ids []string
	var recordType string
	switch changes[0].Change.RecordType {
	case typeAsset:
		recordType = typeAssetValue
		ids, err = q.ListValuesEverOfAsset(ctx, recordID)
	case typeTransaction:
		recordType = typeReimbursement
		ids, err = q.ListReimbursementsEverOfTransaction(ctx, recordID)
	}
	if err != nil || len(ids) == 0 {
		return changes, err
	}
	others, err := q.ListChangesOfRecords(ctx, db.ListChangesOfRecordsParams{
		RecordTypes: []string{recordType}, RecordIds: ids, Limit: maxHistoryEntries + 1,
	})
	if err != nil {
		return nil, err
	}
	changes = append(changes, others...)
	slices.SortFunc(changes, func(a, b db.ListChangesOfRecordsRow) int {
		return cmp.Or(cmp.Compare(b.Change.Seq, a.Change.Seq), cmp.Compare(b.Change.Position, a.Change.Position))
	})
	return changes, nil
}

func historyEntry(ctx context.Context, past *past, row db.ListChangesOfRecordsRow) (*homev1.HistoryEntry, error) {
	savedAt, err := time.Parse(time.RFC3339Nano, row.SavedAt)
	if err != nil {
		return nil, err
	}
	before, after, err := past.takeBack(ctx, row.Change)
	if err != nil {
		return nil, err
	}
	entry := &homev1.HistoryEntry{Seq: uint64(row.Change.Seq), UserId: row.UserID, At: timestamppb.New(savedAt)}
	if before != nil {
		if entry.Before, err = before.record(row.Change.RecordType); err != nil {
			return nil, err
		}
		entry.Before.Version = 0
	}
	if after != nil {
		if entry.After, err = after.record(row.Change.RecordType); err != nil {
			return nil, err
		}
	}
	if before != nil && after != nil {
		entry.ChangedFields = changedFields(entry.GetBefore(), entry.GetAfter())
	}
	return entry, nil
}

// changedFields compares two records of the same kind.
func changedFields(before, after *homev1.Record) []string {
	was, is := kindIn(before), kindIn(after)
	var names []string
	all := is.Descriptor().Fields()
	for i := range all.Len() {
		if field := all.Get(i); !hasSame(field, was, is) {
			names = append(names, string(field.Name()))
		}
	}
	return names
}

func kindIn(record *homev1.Record) protoreflect.Message {
	message := record.ProtoReflect()
	return message.Get(message.WhichOneof(message.Descriptor().Oneofs().ByName("kind"))).Message()
}
