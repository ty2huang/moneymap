package store

import (
	"context"
	"regexp"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
)

type builtin struct {
	name, icon string
	subs       []string
}

// The categories every household starts with. Their ids come from their names and transactions point at them, so a name
// here must never change.
var (
	builtinExpenses = []builtin{
		{"Housing", "home", []string{"Rent", "Property tax", "Condo fees", "Home insurance", "Repairs & maintenance", "Furniture & appliances"}},
		{"Utilities", "bolt", []string{"Electricity", "Heating", "Water", "Internet", "Phone"}},
		{"Food & drink", "utensils", []string{"Groceries", "Restaurants", "Takeout & delivery", "Coffee shops", "Alcohol"}},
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

// addBuiltinCategories adds the ones that aren't there yet, and says if there were any.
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
