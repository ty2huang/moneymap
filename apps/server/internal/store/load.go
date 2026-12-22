package store

import (
	"context"
	"database/sql"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	maxCatchUpChanges = 5000
	maxCatchUpBytes   = 4 << 20
)

type Loaded struct {
	Everything bool
	Records    []*homev1.Record
	ChangeSets []*homev1.ChangeSet
	Seq        uint64
}

func (s *Store) Load(ctx context.Context, m member.Member, epoch string, since uint64) (*Loaded, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	loaded := &Loaded{}
	err := s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		household, err := q.GetHousehold(ctx)
		if err != nil {
			return err
		}
		loaded.Seq = uint64(household.LastSeq)
		if since > 0 && since <= loaded.Seq && epoch == household.Epoch {
			count, err := q.CountChangesSince(ctx, int64(since))
			if err != nil {
				return err
			}
			if count <= maxCatchUpChanges {
				sets, err := changeSetsSince(ctx, q, int64(since))
				if err != nil {
					return err
				}
				if totalSize(sets) <= maxCatchUpBytes {
					loaded.ChangeSets = sets
					return nil
				}
			}
		}
		loaded.Everything = true
		loaded.Records, err = allRecords(ctx, q, household, m.UserID)
		return err
	})
	if err != nil {
		return nil, err
	}
	return loaded, nil
}

func totalSize(sets []*homev1.ChangeSet) (size int) {
	for _, set := range sets {
		size += proto.Size(set)
	}
	return size
}

func allRecords(ctx context.Context, q *db.Queries, household db.Household, userID string) ([]*homev1.Record, error) {
	record, err := householdRecord(household)
	if err != nil {
		return nil, err
	}
	records := []*homev1.Record{record}

	settings, err := q.ListMemberSettings(ctx, userID)
	if err != nil {
		return nil, err
	}
	for _, row := range settings {
		record, err := memberSettingsRecord(row)
		if err != nil {
			return nil, err
		}
		records = append(records, record)
	}
	accounts, err := q.ListAccounts(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range accounts {
		records = append(records, accountRecord(row))
	}
	categories, err := q.ListCategories(ctx)
	if err != nil {
		return nil, err
	}
	for _, parents := range []bool{true, false} {
		for _, row := range categories {
			if (row.ParentID == nil) == parents {
				records = append(records, categoryRecord(row))
			}
		}
	}
	transactions, err := q.ListTransactions(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range transactions {
		records = append(records, transactionRecord(row))
	}
	links, err := q.ListReimbursements(ctx)
	if err != nil {
		return nil, err
	}
	for _, row := range links {
		records = append(records, reimbursementRecord(row))
	}
	return records, nil
}
