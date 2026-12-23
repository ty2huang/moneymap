package store

import (
	"context"
	"slices"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (e *edit) roomEntries() kind[db.RoomEntry, *homev1.RoomEntry] {
	return kind[db.RoomEntry, *homev1.RoomEntry]{
		name:    typeRoomEntry,
		message: (*homev1.Record).GetRoomEntry,
		record:  roomEntryRecord,
		row:     roomEntryRow,
		version: func(r *db.RoomEntry) *int64 { return &r.Version },
		get:     e.q.GetRoomEntry,
		insert: func(ctx context.Context, r db.RoomEntry) error {
			return e.q.InsertRoomEntry(ctx, db.InsertRoomEntryParams(r))
		},
		update: func(ctx context.Context, r db.RoomEntry) error {
			return e.q.UpdateRoomEntry(ctx, db.UpdateRoomEntryParams{
				AsOf: r.AsOf, AmountCents: r.AmountCents, LifetimeLeftCents: r.LifetimeLeftCents,
				EnteredByUserID: r.EnteredByUserID, EnteredAt: r.EnteredAt, Version: r.Version, ID: r.ID,
			})
		},
		remove: func(ctx context.Context, r db.RoomEntry) error { return e.q.DeleteRoomEntry(ctx, r.ID) },
		check:  e.checkRoomEntry,
		noted:  func(action string, _ db.RoomEntry) { e.count(action, typeRoomEntry) },
	}
}

func (e *edit) checkRoomEntry(ctx context.Context, before, next *db.RoomEntry, names []string) ([]*homev1.Error, error) {
	invalid, readOnly := homev1.Error_CODE_INVALID, homev1.Error_CODE_READ_ONLY
	var found problems
	found.add(next.Plan == "", homev1.Error_CODE_REQUIRED, "plan")
	found.add(next.UserID == "", homev1.Error_CODE_REQUIRED, "user_id")
	found.add(len(next.UserID) > maxUserID, invalid, "user_id")
	if before == nil || slices.Contains(names, "as_of") {
		found.addPastDate(next.AsOf, e.today, "as_of")
	}
	found.add(next.AmountCents < -maxCents || next.AmountCents > maxCents, invalid, "amount_cents")
	left := next.LifetimeLeftCents
	if next.Plan == "fhsa" {
		found.add(left == nil, homev1.Error_CODE_REQUIRED, "lifetime_left_cents")
		found.add(left != nil && (*left < 0 || *left > fhsaLifetimeCents), invalid, "lifetime_left_cents")
	} else {
		found.add(left != nil, invalid, "lifetime_left_cents")
	}
	if before != nil {
		found.add(next.Plan != before.Plan, readOnly, "plan")
		found.add(next.UserID != before.UserID, readOnly, "user_id")
	}
	if len(found) > 0 {
		return found, nil
	}
	if before == nil || before.AmountCents != next.AmountCents || before.AsOf != next.AsOf ||
		!sameCents(before.LifetimeLeftCents, next.LifetimeLeftCents) {
		next.EnteredByUserID, next.EnteredAt = e.userID, e.now.Format(timeLayout)
	} else {
		next.EnteredByUserID, next.EnteredAt = before.EnteredByUserID, before.EnteredAt
	}
	if before != nil && before.AsOf == next.AsOf {
		return nil, nil
	}
	same, err := e.q.GetRoomEntryOn(ctx, db.GetRoomEntryOnParams{Plan: next.Plan, UserID: next.UserID, AsOf: next.AsOf})
	return alreadyThere(same.ID, "as_of", err)
}

func sameCents(a, b *int64) bool { return a == b || (a != nil && b != nil && *a == *b) }
