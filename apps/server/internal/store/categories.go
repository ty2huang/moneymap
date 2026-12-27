package store

import (
	"context"
	"database/sql"
	"errors"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

type builtin struct {
	name, icon string
	subs       []string
}

var (
	// Ids are made from these names and saved in transactions, so a released name must only change with
	// a migration that moves what was saved.
	builtinExpenses = []builtin{
		{"Housing", "home", []string{"Rent", "Property tax", "Condo fees", "Home insurance", "Repairs & maintenance", "Furniture & appliances"}},
		{"Utilities", "bolt", []string{"Electricity", "Heating", "Water", "Internet", "Phone"}},
		{"Food & drink", "utensils", []string{"Groceries", "Restaurants", "Takeout & delivery", "Fast food", "Alcohol"}},
		{"Transportation", "car", []string{"Fuel", "Public transit", "Parking", "Taxi & rideshare", "Car insurance", "Car maintenance", "Licence & registration"}},
		{"Health", "heart", []string{"Medical", "Dental", "Vision", "Prescriptions", "Fitness"}},
		{"Children", "smile", []string{"Child care", "School", "Activities & camps", "Toys & supplies"}},
		{"Shopping", "bag", []string{"Clothing", "Electronics", "Household supplies"}},
		{"Personal care", "scissors", []string{"Hair", "Toiletries & cosmetics"}},
		{"Entertainment", "ticket", []string{"Streaming & subscriptions", "Events & outings", "Books & music", "Games & hobbies"}},
		{"Travel", "plane", []string{"Flights", "Hotels", "Car rental", "Travel insurance"}},
		{"Education", "book", []string{"Tuition", "Courses", "Textbooks"}},
		{"Gifts & donations", "gift", []string{"Gifts", "Charity"}},
		{"Fees & interest", "landmark", []string{"Bank fees", "Credit card interest", "Legal & accounting"}},
		{"Taxes", "receipt", []string{"Income tax", "Tax instalments"}},
		{"Other expenses", "package", []string{"Fines & penalties", "Miscellaneous"}},
	}
	builtinIncome = []builtin{
		{"Employment", "briefcase", []string{"Salary", "Bonus", "Overtime"}},
		{"Self-employment", "laptop", []string{"Freelance", "Business income"}},
		{"Investments", "trending", []string{"Interest", "Dividends"}},
		{"Government benefits", "shield", []string{"Canada Child Benefit", "Employment Insurance", "CPP & OAS", "GST/HST credit"}},
		{"Refunds", "rotate", []string{"Tax refund", "Expense reimbursement", "Insurance claim", "Returned purchase"}},
		{"Rental income", "key", []string{"Long-term rent", "Short-term rentals"}},
		{"Gifts received", "gift", []string{"Cash gifts", "Inheritance"}},
		{"Other income", "package", []string{"Sold items", "Miscellaneous"}},
	}
)

var notInSlug = regexp.MustCompile(`[^a-z0-9]+`)

func slug(name string) string {
	name = strings.ReplaceAll(strings.ToLower(name), "&", "and")
	return strings.Trim(notInSlug.ReplaceAllString(name, "-"), "-")
}

func addBuiltinCategories(ctx context.Context, q *db.Queries) (added bool, err error) {
	add := func(row db.AddBuiltinCategoryParams) error {
		n, err := q.AddBuiltinCategory(ctx, row)
		added = added || n > 0
		return err
	}
	for _, group := range []struct {
		flow, prefix string
		list         []builtin
	}{{"expense", "", builtinExpenses}, {"income", "income.", builtinIncome}} {
		for i, c := range group.list {
			id := group.prefix + slug(c.name)
			if err := add(db.AddBuiltinCategoryParams{
				ID: id, Type: group.flow, Name: c.name, Icon: c.icon, DefaultPosition: int64(i),
			}); err != nil {
				return added, err
			}
			// It wasn't added if the household has its own with the same name.
			if _, err := q.GetCategory(ctx, id); errors.Is(err, sql.ErrNoRows) {
				continue
			} else if err != nil {
				return added, err
			}
			for j, sub := range c.subs {
				if err := add(db.AddBuiltinCategoryParams{
					ID: id + "." + slug(sub), Type: group.flow, ParentID: &id, Name: sub, DefaultPosition: int64(j),
				}); err != nil {
					return added, err
				}
			}
		}
	}
	return added, nil
}

func (e *edit) applyCategory(ctx context.Context, change *homev1.Change) ([]*homev1.Error, error) {
	id, wanted := change.GetRecord().GetId(), change.GetRecord().GetCategory()
	if wanted == nil {
		return problem(homev1.Error_CODE_INVALID, "record"), nil
	}
	row, err := e.q.GetCategory(ctx, id)
	exists := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	switch change.GetOperation() {
	case homev1.Operation_OPERATION_CREATE:
		if exists {
			return problem(homev1.Error_CODE_INVALID, "id"), nil
		}
		return e.createCategory(ctx, categoryRow(id, wanted))

	case homev1.Operation_OPERATION_UPDATE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		merged, problems := updated(change, categoryRecord(row).GetCategory(), wanted)
		if len(problems) > 0 {
			return problems, nil
		}
		return e.updateCategory(ctx, row, categoryRow(id, merged))

	case homev1.Operation_OPERATION_DELETE:
		if !exists {
			return problem(homev1.Error_CODE_NOT_FOUND, "id"), nil
		}
		if problems := checkExpected(change, categoryRecord(row).GetCategory(), nil); len(problems) > 0 {
			return problems, nil
		}
		if row.Builtin == 1 {
			return problem(homev1.Error_CODE_READ_ONLY, "id"), nil
		}
		return nil, e.deleteCategory(ctx, row)
	}
	return problem(homev1.Error_CODE_INVALID, "operation"), nil
}

func (e *edit) createCategory(ctx context.Context, next db.Category) ([]*homev1.Error, error) {
	if next.Builtin == 1 {
		return problem(homev1.Error_CODE_READ_ONLY, "builtin"), nil
	}
	if next.Type == "" {
		return problem(homev1.Error_CODE_REQUIRED, "type"), nil
	}
	if next.ParentID != nil {
		parent, err := e.q.GetCategory(ctx, *next.ParentID)
		if errors.Is(err, sql.ErrNoRows) {
			return problem(homev1.Error_CODE_NOT_FOUND, "parent_id"), nil
		}
		if err != nil {
			return nil, err
		}
		if parent.ParentID != nil {
			return problem(homev1.Error_CODE_INVALID, "parent_id"), nil
		}
		if parent.Type != next.Type {
			return problem(homev1.Error_CODE_INVALID, "type"), nil
		}
	}
	siblings, err := e.siblingsOf(ctx, next)
	if err != nil {
		return nil, err
	}
	if problems := checkCategory(next, siblings); len(problems) > 0 {
		return problems, nil
	}
	next.DefaultPosition = 0
	for _, sibling := range siblings {
		next.DefaultPosition = max(next.DefaultPosition, sibling.DefaultPosition+1)
	}
	next.Version = e.seq
	if err := e.q.InsertCategory(ctx, db.InsertCategoryParams(next)); err != nil {
		return nil, err
	}
	e.log("added", typeCategory, next.Name, "")
	return nil, e.remember(typeCategory, "create", categoryRecord(next), nil, next)
}

func (e *edit) updateCategory(ctx context.Context, before, next db.Category) ([]*homev1.Error, error) {
	next.Version = before.Version
	if reflect.DeepEqual(before, next) {
		return nil, nil
	}
	var problems []*homev1.Error
	for _, fixed := range []struct {
		field   string
		changed bool
	}{
		{"type", next.Type != before.Type},
		{"parent_id", !reflect.DeepEqual(next.ParentID, before.ParentID)},
		{"builtin", next.Builtin != before.Builtin},
		{"default_position", next.DefaultPosition != before.DefaultPosition},
		{"name", before.Builtin == 1 && next.Name != before.Name},
		{"icon", before.Builtin == 1 && next.Icon != before.Icon},
	} {
		if fixed.changed {
			problems = append(problems, problem(homev1.Error_CODE_READ_ONLY, fixed.field)...)
		}
	}
	if len(problems) > 0 {
		return problems, nil
	}
	if next.Name != before.Name || next.Icon != before.Icon {
		siblings, err := e.siblingsOf(ctx, next)
		if err != nil {
			return nil, err
		}
		if problems := checkCategory(next, siblings); len(problems) > 0 {
			return problems, nil
		}
	}
	next.Version = e.seq
	if err := e.q.UpdateCategory(ctx, db.UpdateCategoryParams{
		Name: next.Name, Icon: next.Icon, CustomPosition: next.CustomPosition, Hidden: next.Hidden, Version: next.Version, ID: next.ID,
	}); err != nil {
		return nil, err
	}
	if next.Name != before.Name {
		e.log("renamed", typeCategory, next.Name, before.Name)
	} else if next.Icon != before.Icon {
		e.log("edited", typeCategory, next.Name, "")
	}
	if next.Hidden != before.Hidden {
		action := "unhidden"
		if next.Hidden == 1 {
			action = "hidden"
		}
		e.log(action, typeCategory, next.Name, "")
	}
	return nil, e.remember(typeCategory, "update", categoryRecord(next), before, next)
}

func (e *edit) deleteCategory(ctx context.Context, row db.Category) error {
	subcategories, err := e.q.ListSiblingCategories(ctx, db.ListSiblingCategoriesParams{Type: row.Type, ParentID: row.ID})
	if err != nil {
		return err
	}
	for _, gone := range append(subcategories, row) {
		transactions, err := e.q.ListTransactionsOfCategory(ctx, &gone.ID)
		if err != nil {
			return err
		}
		for _, t := range transactions {
			next := t
			next.CategoryID = row.ParentID
			if err := e.updateTransaction(ctx, t, next); err != nil {
				return err
			}
		}
		if err := e.q.DeleteCategory(ctx, gone.ID); err != nil {
			return err
		}
		if err := e.remember(typeCategory, "delete", categoryRecord(gone), gone, nil); err != nil {
			return err
		}
	}
	e.log("deleted", typeCategory, row.Name, "")
	return nil
}

func (e *edit) siblingsOf(ctx context.Context, row db.Category) ([]db.Category, error) {
	parentID := ""
	if row.ParentID != nil {
		parentID = *row.ParentID
	}
	siblings, err := e.q.ListSiblingCategories(ctx, db.ListSiblingCategoriesParams{Type: row.Type, ParentID: parentID})
	return slices.DeleteFunc(siblings, func(sibling db.Category) bool { return sibling.ID == row.ID }), err
}

func checkCategory(next db.Category, siblings []db.Category) []*homev1.Error {
	if next.Name == "" {
		return problem(homev1.Error_CODE_REQUIRED, "name")
	}
	if utf8.RuneCountInString(next.Name) > maxName {
		return problem(homev1.Error_CODE_INVALID, "name")
	}
	if len(next.Icon) > maxName || (next.ParentID != nil && next.Icon != "") {
		return problem(homev1.Error_CODE_INVALID, "icon")
	}
	for _, sibling := range siblings {
		if strings.EqualFold(sibling.Name, next.Name) {
			return []*homev1.Error{{Code: homev1.Error_CODE_DUPLICATE_NAME, Field: "name", RelatedId: sibling.ID}}
		}
	}
	return nil
}
