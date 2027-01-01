package store

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"reflect"
	"regexp"
	"slices"
	"time"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var startFrom = regexp.MustCompile(`^(this-year|last-12|[12][0-9]{3}(-(0[1-9]|1[0-2]))?)$`)

func (e *edit) applyHouseholdSettings(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	if change.GetRecord().GetId() != householdID {
		return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
	}
	if change.GetOperation() != homev1.Operation_OPERATION_UPDATE {
		return problem(homev1.Error_CODE_READ_ONLY, "operation"), nil
	}
	wanted := change.GetRecord().GetHouseholdSettings()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	before, err := e.q.GetHousehold(ctx)
	if err != nil {
		return nil, err
	}
	record, err := householdRecord(before)
	if err != nil {
		return nil, err
	}
	merged, problems := updated(change, record.GetHouseholdSettings(), wanted)
	if len(problems) > 0 {
		return problems, nil
	}

	if nameIn(currencies, merged.GetCurrency()) != before.Currency {
		return problem(homev1.Error_CODE_READ_ONLY, "currency"), nil
	}
	if merged.GetTimeZone() != before.TimeZone {
		return problem(homev1.Error_CODE_READ_ONLY, "time_zone"), nil
	}
	if merged.StartFrom != nil && !startFrom.MatchString(merged.GetStartFrom()) {
		return problem(homev1.Error_CODE_INVALID, "start_from"), nil
	}

	next := before
	next.StartFrom = merged.StartFrom
	if next.StartSkips = nameList(pages, merged.GetStartSkips()); next.StartSkips == "" {
		return problem(homev1.Error_CODE_INVALID, "start_skips"), nil
	}
	if next.CategorySuggestion = nameIn(categorySuggestions, merged.GetCategorySuggestion()); next.CategorySuggestion == "" {
		return problem(homev1.Error_CODE_INVALID, "category_suggestion"), nil
	}
	if reflect.DeepEqual(before, next) {
		return nil, nil
	}
	next.Version = e.seq
	if err := e.q.UpdateHouseholdSettings(ctx, db.UpdateHouseholdSettingsParams{
		StartFrom: next.StartFrom, StartSkips: next.StartSkips, CategorySuggestion: next.CategorySuggestion, Version: next.Version,
	}); err != nil {
		return nil, err
	}
	if !reflect.DeepEqual(before.StartFrom, next.StartFrom) || before.StartSkips != next.StartSkips {
		e.log("start_date_set", typeHouseholdSettings, "", merged.GetStartFrom())
	}
	if before.CategorySuggestion != next.CategorySuggestion {
		e.log("category_suggestion_set", typeHouseholdSettings, "", next.CategorySuggestion)
	}
	if record, err = householdRecord(next); err != nil {
		return nil, err
	}
	return nil, e.remember(typeHouseholdSettings, "update", record, before, next)
}

// SetTimeZone goes in the history as a change that nobody made. The apps have to be disconnected, because that's what gets
// them to ask for it.
func (s *Store) SetTimeZone(ctx context.Context, zone string) error {
	if _, err := timezone.Load(zone); err != nil {
		return err
	}
	return s.inTx(ctx, func(tx *sql.Tx) error {
		q := db.New(tx)
		before, err := q.GetHousehold(ctx)
		if err != nil {
			return err
		}
		e := &edit{q: q, seq: before.LastSeq + 1, now: s.now().UTC().Truncate(time.Millisecond)}
		next := before
		next.TimeZone, next.Version = zone, e.seq
		if err := q.SetTimeZone(ctx, db.SetTimeZoneParams{TimeZone: next.TimeZone, Version: next.Version}); err != nil {
			return err
		}
		record, err := householdRecord(next)
		if err != nil {
			return err
		}
		if err := e.remember(typeHouseholdSettings, "update", record, before, next); err != nil {
			return err
		}
		commitID := newID()
		if err := q.InsertCommit(ctx, db.InsertCommitParams{CommitID: commitID, UserID: "", Results: []byte{}}); err != nil {
			return err
		}
		_, err = s.recordHistory(ctx, e, member.Member{}, commitID)
		return err
	})
}

func (e *edit) applyMemberSettings(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	id := change.GetRecord().GetId()
	if id != e.userID {
		return problem(homev1.Error_CODE_NOT_ALLOWED, "id"), nil
	}
	if change.GetOperation() != homev1.Operation_OPERATION_UPDATE {
		return problem(homev1.Error_CODE_READ_ONLY, "operation"), nil
	}
	wanted := change.GetRecord().GetMemberSettings()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	before, err := e.q.GetMemberSettings(ctx, id)
	isNew := errors.Is(err, sql.ErrNoRows)
	if isNew {
		before = db.MemberSetting{UserID: id, ReportHidden: "[]", SetupStepsDone: "[]"}
	} else if err != nil {
		return nil, err
	}
	record, err := memberSettingsRecord(before)
	if err != nil {
		return nil, err
	}
	merged, problems := updated(change, record.GetMemberSettings(), wanted)
	if len(problems) > 0 {
		return problems, nil
	}

	next := before
	next.CategorySort = nil
	if sort := merged.GetCategorySort(); sort != homev1.CategorySort_CATEGORY_SORT_UNSPECIFIED {
		name := nameIn(categorySorts, sort)
		if name == "" {
			return problem(homev1.Error_CODE_INVALID, "category_sort"), nil
		}
		next.CategorySort = &name
	}
	if next.ReportHidden, err = e.existingCategories(ctx, merged.GetReportHiddenCategoryIds()); err != nil {
		return nil, err
	}
	if next.SetupStepsDone = nameList(setupSteps, merged.GetSetupStepsDone()); next.SetupStepsDone == "" {
		return problem(homev1.Error_CODE_INVALID, "setup_steps_done"), nil
	}
	if reflect.DeepEqual(before, next) {
		return nil, nil
	}
	next.Version = e.seq
	if err := e.q.PutMemberSettings(ctx, db.PutMemberSettingsParams(next)); err != nil {
		return nil, err
	}
	if record, err = memberSettingsRecord(next); err != nil {
		return nil, err
	}
	if isNew {
		return nil, e.remember(typeMemberSettings, "create", record, nil, next)
	}
	return nil, e.remember(typeMemberSettings, "update", record, before, next)
}

func (e *edit) existingCategories(ctx context.Context, ids []string) (string, error) {
	kept := []string{}
	if len(ids) > 0 {
		categories, err := e.q.ListCategories(ctx)
		if err != nil {
			return "", err
		}
		for _, category := range categories {
			if slices.Contains(ids, category.ID) {
				kept = append(kept, category.ID)
			}
		}
	}
	text, err := json.Marshal(kept)
	return string(text), err
}
