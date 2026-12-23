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

func (e *edit) assets() kind[db.Asset, *homev1.Asset] {
	return kind[db.Asset, *homev1.Asset]{
		name:    typeAsset,
		message: (*homev1.Record).GetAsset,
		record:  always(assetRecord),
		row:     assetRow,
		version: func(a *db.Asset) *int64 { return &a.Version },
		get:     e.q.GetAsset,
		insert: func(ctx context.Context, a db.Asset) error {
			return e.q.InsertAsset(ctx, db.InsertAssetParams(a))
		},
		update: func(ctx context.Context, a db.Asset) error {
			return e.q.UpdateAsset(ctx, db.UpdateAssetParams{
				Name: a.Name, Type: a.Type, OwnerUserID: a.OwnerUserID, PurchasedOn: a.PurchasedOn,
				PurchasePriceCents: a.PurchasePriceCents, LinkedAccountID: a.LinkedAccountID, SoldOn: a.SoldOn,
				SoldPriceCents: a.SoldPriceCents, Notes: a.Notes, Version: a.Version, ID: a.ID,
			})
		},
		remove: func(ctx context.Context, a db.Asset) error {
			values, err := e.q.ListValuesOfAsset(ctx, a.ID)
			if err != nil {
				return err
			}
			for _, value := range values {
				if err := e.q.DeleteAssetValue(ctx, value.ID); err != nil {
					return err
				}
				if err := e.remember(typeAssetValue, "delete", assetValueRecord(value), value, nil); err != nil {
					return err
				}
			}
			return e.q.DeleteAsset(ctx, a.ID)
		},
		check: e.checkAsset,
		noted: func(action string, a db.Asset) { e.log(action, typeAsset, a.Name, "") },
	}
}

func (e *edit) checkAsset(ctx context.Context, before, next *db.Asset, names []string) ([]*homev1.Error, error) {
	invalid, required := homev1.Error_CODE_INVALID, homev1.Error_CODE_REQUIRED
	isGiven := func(name string) bool { return before == nil || slices.Contains(names, name) }
	isPrice := func(cents *int64) bool { return cents == nil || (*cents >= 0 && *cents <= maxCents) }
	var found problems
	found.add(next.Name == "", required, "name")
	found.add(utf8.RuneCountInString(next.Name) > maxName, invalid, "name")
	found.add(next.Type == "", required, "type")
	found.add(next.OwnerUserID != nil && (*next.OwnerUserID == "" || len(*next.OwnerUserID) > maxUserID), invalid, "owner_user_id")
	found.add(!isPrice(next.PurchasePriceCents), invalid, "purchase_price_cents")
	found.add(!isPrice(next.SoldPriceCents), invalid, "sold_price_cents")
	found.add(utf8.RuneCountInString(next.Notes) > maxDescription, invalid, "notes")
	if next.PurchasedOn != nil && isGiven("purchased_on") {
		found.addPastDate(*next.PurchasedOn, e.today, "purchased_on")
	}
	if next.SoldOn != nil && isGiven("sold_on") {
		found.addPastDate(*next.SoldOn, e.today, "sold_on")
	}
	found.add(next.SoldOn == nil && next.SoldPriceCents != nil, required, "sold_on")
	found.add(next.SoldOn != nil && next.SoldPriceCents == nil, required, "sold_price_cents")
	found.add(next.SoldOn != nil && next.PurchasedOn != nil && *next.SoldOn < *next.PurchasedOn, invalid, "sold_on")
	if len(found) > 0 || next.LinkedAccountID == nil {
		return found, nil
	}
	account, err := e.q.GetAccount(ctx, *next.LinkedAccountID)
	if errors.Is(err, sql.ErrNoRows) {
		return problem(homev1.Error_CODE_NOT_FOUND, "linked_account_id"), nil
	}
	if err == nil && !slices.Contains(loanTypes, account.Type) {
		return problem(invalid, "linked_account_id"), nil
	}
	return nil, err
}

func (e *edit) assetValues() kind[db.AssetValue, *homev1.AssetValue] {
	return kind[db.AssetValue, *homev1.AssetValue]{
		name:    typeAssetValue,
		message: (*homev1.Record).GetAssetValue,
		record:  always(assetValueRecord),
		row:     assetValueRow,
		version: func(v *db.AssetValue) *int64 { return &v.Version },
		get:     e.q.GetAssetValue,
		insert: func(ctx context.Context, v db.AssetValue) error {
			return e.q.InsertAssetValue(ctx, db.InsertAssetValueParams(v))
		},
		update: func(ctx context.Context, v db.AssetValue) error {
			return e.q.UpdateAssetValue(ctx, db.UpdateAssetValueParams{
				ValuedOn: v.ValuedOn, ValueCents: v.ValueCents, Method: v.Method, Version: v.Version, ID: v.ID,
			})
		},
		remove: func(ctx context.Context, v db.AssetValue) error { return e.q.DeleteAssetValue(ctx, v.ID) },
		check:  e.checkAssetValue,
		noted:  func(action string, _ db.AssetValue) { e.count(action, typeAssetValue) },
	}
}

func (e *edit) checkAssetValue(ctx context.Context, before, next *db.AssetValue, names []string) ([]*homev1.Error, error) {
	var found problems
	if before == nil || slices.Contains(names, "valued_on") {
		found.addPastDate(next.ValuedOn, e.today, "valued_on")
	}
	found.add(next.ValueCents < 0 || next.ValueCents > maxCents, homev1.Error_CODE_INVALID, "value_cents")
	found.add(next.Method == "", homev1.Error_CODE_REQUIRED, "method")
	found.add(before != nil && next.AssetID != before.AssetID, homev1.Error_CODE_READ_ONLY, "asset_id")
	if len(found) > 0 {
		return found, nil
	}
	if before == nil {
		_, err := e.q.GetAsset(ctx, next.AssetID)
		if errors.Is(err, sql.ErrNoRows) {
			return problem(homev1.Error_CODE_NOT_FOUND, "asset_id"), nil
		}
		if err != nil {
			return nil, err
		}
	} else if before.ValuedOn == next.ValuedOn {
		return nil, nil
	}
	same, err := e.q.GetAssetValueOn(ctx, db.GetAssetValueOnParams{AssetID: next.AssetID, ValuedOn: next.ValuedOn})
	return alreadyThere(same.ID, "valued_on", err)
}
