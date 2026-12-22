package store

import (
	"context"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

// With more changes than this to catch up on, loading everything again is quicker.
const maxCatchUpChanges = 5000

// Loaded is what an app needs to be up to date: every record, or only the changes since it was last connected.
type Loaded struct {
	Everything bool
	Records    []*homev1.Record    // when Everything
	ChangeSets []*homev1.ChangeSet // otherwise
	Seq        uint64
}

// Load returns what changed since the app was last connected, or everything if it has nothing or that isn't possible.
func (s *Store) Load(ctx context.Context, m member.Member, epoch string, since uint64) (*Loaded, error) {
	if err := s.check(m); err != nil {
		return nil, err
	}
	loaded := &Loaded{}
	err := s.inTx(ctx, func(q *db.Queries) error {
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
				loaded.ChangeSets, err = changeSetsSince(ctx, q, int64(since))
				return err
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

// allRecords lists records so that each one comes after those it points at.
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
