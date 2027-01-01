package store

import (
	"path/filepath"
	"slices"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

var viewer = member.Member{UserID: "u_3", HouseholdID: "h_test", Role: homev1.Role_ROLE_VIEWER}

func setUpOn(t *testing.T, today string) *fixture {
	f := setUp(t)
	noon, err := time.Parse(time.RFC3339, today+"T12:00:00-05:00")
	if err != nil {
		t.Fatal(err)
	}
	f.now = func() time.Time { return noon }
	return f
}

func recordChange(op homev1.Operation, record *homev1.Record, names ...string) *homev1.Change {
	c := &homev1.Change{Operation: op, Record: record}
	if len(names) > 0 {
		c.Fields = &fieldmaskpb.FieldMask{Paths: names}
	}
	return c
}

func accountChange(op homev1.Operation, id string, a *homev1.Account, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_Account{Account: a}}, names...)
}

func categoryChange(op homev1.Operation, id string, c *homev1.Category, names ...string) *homev1.Change {
	return recordChange(op, &homev1.Record{Id: id, Kind: &homev1.Record_Category{Category: c}}, names...)
}

func householdChange(h *homev1.HouseholdSettings, names ...string) *homev1.Change {
	return recordChange(update, &homev1.Record{Id: "household", Kind: &homev1.Record_HouseholdSettings{HouseholdSettings: h}}, names...)
}

func memberChange(id string, s *homev1.MemberSettings, names ...string) *homev1.Change {
	return recordChange(update, &homev1.Record{Id: id, Kind: &homev1.Record_MemberSettings{MemberSettings: s}}, names...)
}

func card() *homev1.Account {
	return &homev1.Account{
		Name: "Card", Type: homev1.AccountType_ACCOUNT_TYPE_CREDIT_CARD, Currency: homev1.Currency_CURRENCY_CAD,
		StartOn: "2026-12-01", StartBalanceCents: 100_00, CreditLimitCents: proto.Int64(5000_00), InterestRateE3: proto.Int32(19_990),
	}
}

func (f *fixture) account(id string) *homev1.Account {
	f.t.Helper()
	row, err := db.New(f.sql).GetAccount(f.t.Context(), id)
	if err != nil {
		f.t.Fatal(err)
	}
	return accountRecord(row).GetAccount()
}

func (f *fixture) category(id string) *homev1.Category {
	f.t.Helper()
	row, err := db.New(f.sql).GetCategory(f.t.Context(), id)
	if err != nil {
		f.t.Fatal(err)
	}
	return categoryRecord(row).GetCategory()
}

func (f *fixture) balance(id string) int64 {
	f.t.Helper()
	balances, err := f.Balances(f.t.Context(), viewer)
	if err != nil {
		f.t.Fatal(err)
	}
	for _, account := range balances.GetAccounts() {
		if account.GetAccountId() == id {
			return account.GetBalanceCents()
		}
	}
	f.t.Fatalf("no balance for %s", id)
	return 0
}

func (f *fixture) spend(account, date, category string, flow homev1.Flow, cents int64) string {
	f.t.Helper()
	id := newID()
	t := &homev1.Transaction{HappenedOn: date, Type: flow, AccountId: account, AmountCents: &cents}
	if category != "" {
		t.CategoryId = &category
	}
	f.save(change(create, id, t))
	return id
}

func TestANewHouseholdStartsWithOnlyCategories(t *testing.T) {
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), home)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	loaded, err := s.Load(t.Context(), owner, "", 0)
	if err != nil {
		t.Fatal(err)
	}
	for _, record := range loaded.Records {
		if record.GetCategory() == nil && record.GetHouseholdSettings() == nil {
			t.Errorf("got %v", record)
		}
	}
}

func TestRulesForAccounts(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	id := newID()
	f.save(accountChange(create, id, card()))
	set := func(a *homev1.Account, names ...string) *homev1.Change { return accountChange(update, id, a, names...) }
	with := func(edit func(*homev1.Account)) *homev1.Change {
		a := card()
		edit(a)
		return accountChange(create, newID(), a)
	}
	const invalid, required, readOnly = homev1.Error_CODE_INVALID, homev1.Error_CODE_REQUIRED, homev1.Error_CODE_READ_ONLY

	for name, test := range map[string]struct {
		change *homev1.Change
		code   homev1.Error_Code
		field  string
	}{
		"blank name":              {set(&homev1.Account{Name: "  "}, "name"), required, "name"},
		"no type":                 {with(func(a *homev1.Account) { a.Type = 0 }), required, "type"},
		"no currency":             {with(func(a *homev1.Account) { a.Currency = 0 }), required, "currency"},
		"no start":                {with(func(a *homev1.Account) { a.StartOn = "" }), required, "start_on"},
		"starts tomorrow":         {with(func(a *homev1.Account) { a.StartOn = "2026-12-23" }), invalid, "start_on"},
		"another currency":        {set(&homev1.Account{Currency: homev1.Currency_CURRENCY_USD}, "currency"), readOnly, "currency"},
		"three digits":            {set(&homev1.Account{Last4: "123"}, "last4"), invalid, "last4"},
		"owes less than nothing":  {set(&homev1.Account{StartBalanceCents: -1}, "start_balance_cents"), invalid, "start_balance_cents"},
		"rate over 100%":          {set(&homev1.Account{InterestRateE3: proto.Int32(100_001)}, "interest_rate_e3"), invalid, "interest_rate_e3"},
		"limit on a bank account": {accountChange(update, f.cad, &homev1.Account{CreditLimitCents: proto.Int64(1)}, "credit_limit_cents"), invalid, "credit_limit_cents"},
		"disabled tomorrow":       {set(&homev1.Account{DisabledOn: proto.String("2026-12-23")}, "disabled_on"), invalid, "disabled_on"},
		"owner without an id":     {set(&homev1.Account{OwnerUserId: proto.String("")}, "owner_user_id"), invalid, "owner_user_id"},
		"nobody's TFSA":           {with(func(a *homev1.Account) { a.Type, a.CreditLimitCents, a.InterestRateE3 = tfsa, nil, nil }), required, "owner_user_id"},
		"card to nobody's RRSP":   {set(&homev1.Account{Type: rrsp}, "type"), required, "owner_user_id"},
		"deleted while active":    {accountChange(remove, id, &homev1.Account{}), homev1.Error_CODE_ACCOUNT_ACTIVE, "id"},
		"missing":                 {accountChange(update, newID(), &homev1.Account{}, "name"), homev1.Error_CODE_NOT_FOUND, "id"},
	} {
		t.Run(name, func(t *testing.T) {
			f.t = t
			f.refuse(test.change, test.code, test.field)
		})
	}
	f.t = t

	f.save(set(&homev1.Account{Name: " Travel card ", OwnerUserId: proto.String("u_1")}, "name", "owner_user_id"))
	if got := f.account(id); got.GetName() != "Travel card" || got.GetOwnerUserId() != "u_1" || got.GetCreditLimitCents() != 5000_00 {
		t.Errorf("got %v", got)
	}
	f.save(set(&homev1.Account{Type: homev1.AccountType_ACCOUNT_TYPE_CHEQUING}, "type"))
	if got := f.account(id); got.CreditLimitCents != nil || got.InterestRateE3 != nil {
		t.Errorf("a chequing account kept its limit or rate: %v", got)
	}
}

func TestAccountNamesBelongToOneAccountEvenWhenDisabled(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	id := newID()
	a := card()
	a.Name = "Épargne"
	f.save(accountChange(create, id, a))
	f.save(accountChange(update, id, &homev1.Account{Name: "ÉPARGNE"}, "name"))
	a.Name = " épargne "
	const duplicate = homev1.Error_CODE_DUPLICATE_NAME
	if got := f.refuse(accountChange(create, newID(), a), duplicate, "name"); got.GetRelatedId() != id {
		t.Fatalf("duplicate refers to %q, want %q", got.GetRelatedId(), id)
	}
	f.save(accountChange(update, id, &homev1.Account{DisabledOn: proto.String("2026-12-01")}, "disabled_on"))
	f.refuse(accountChange(update, f.cad, a, "name"), duplicate, "name")
	f.refuse(accountChange(create, newID(), a), duplicate, "name")
}

func TestExistingDuplicateAccountsKeepTheirTransactions(t *testing.T) {
	f := setUp(t)
	if _, err := f.sql.ExecContext(t.Context(), "UPDATE accounts SET name = 'cad' WHERE id = ?", f.usd); err != nil {
		t.Fatal(err)
	}
	id := f.spend(f.usd, "2026-02-01", "", expense, 123)
	f.save(accountChange(update, f.usd, &homev1.Account{Institution: "Bank"}, "institution"))
	f.save(accountChange(update, f.usd, &homev1.Account{Name: "Travel"}, "name"))
	if f.account(f.cad).Name != "CAD" || f.account(f.usd).Name != "Travel" || f.transaction(id).AccountId != f.usd {
		t.Fatal("renaming a duplicate changed the other account or moved its transaction")
	}
}

func TestAPlanNeedsAnOwner(t *testing.T) {
	path := databaseAt(t, 4)
	run(t, path, `INSERT INTO accounts (id, name, type, currency, start_on, start_balance_cents, version)
		VALUES ('joint', 'Joint TFSA', 'tfsa', 'CAD', '2026-01-01', 0, 1)`)
	s, err := Open(t.Context(), path, home)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	f := &fixture{Store: s, t: t}

	f.save(accountChange(update, "joint", &homev1.Account{Name: "TFSA"}, "name"))
	f.refuse(accountChange(update, "joint", &homev1.Account{Type: fhsa}, "type"), homev1.Error_CODE_REQUIRED, "owner_user_id")
	f.save(accountChange(update, "joint", &homev1.Account{OwnerUserId: proto.String("u_1")}, "owner_user_id"))
	f.refuse(accountChange(update, "joint", &homev1.Account{}, "owner_user_id"), homev1.Error_CODE_REQUIRED, "owner_user_id")
	f.save(accountChange(update, "joint", &homev1.Account{Type: homev1.AccountType_ACCOUNT_TYPE_SAVINGS}, "type", "owner_user_id"))
}

func TestBalancesCountFromTheStartUntilToday(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	bank, owed := newID(), newID()
	chequing := card()
	chequing.Name = "Chequing"
	chequing.Type, chequing.CreditLimitCents, chequing.InterestRateE3 = homev1.AccountType_ACCOUNT_TYPE_CHEQUING, nil, nil
	f.save(accountChange(create, bank, chequing), accountChange(create, owed, card()))
	for _, id := range []string{bank, owed} {
		f.spend(id, "2026-11-30", "", expense, 1)
		f.spend(id, "2026-12-01", "", expense, 30_00)
		f.spend(id, "2026-12-22", "", income, 5_00)
		f.spend(id, "2026-12-23", "", expense, 2)
		f.save(change(create, newID(), &homev1.Transaction{HappenedOn: "2026-12-02", Type: expense, AccountId: id}))
	}
	if got := f.balance(bank); got != 75_00 {
		t.Errorf("chequing holds %d, want 7500", got)
	}
	if got := f.balance(owed); got != 125_00 {
		t.Errorf("the card owes %d, want 12500", got)
	}
	if got := f.balance(f.usd); got != 0 {
		t.Errorf("an unused account holds %d, want 0", got)
	}

	f.spend(bank, "2026-12-22", "", expense, 10_00)
	if got := f.balance(bank); got != 65_00 {
		t.Errorf("after another expense, chequing holds %d, want 6500", got)
	}
	f.now = func() time.Time { return time.Date(2026, 12, 23, 17, 0, 0, 0, time.UTC) }
	if got := f.balance(bank); got != 64_98 {
		t.Errorf("a day later, chequing holds %d, want 6498", got)
	}
}

func TestDeletingAnAccountDeletesItsTransactionsAndLinks(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	id := newID()
	f.save(accountChange(create, id, card()))
	spent, deposit := f.spend(id, "2026-12-05", "", expense, 50_00), f.spend(f.cad, "2026-12-06", "", income, 50_00)
	f.save(linkChange(create, newID(), spent, deposit, 50_00))
	f.save(accountChange(update, id, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))

	set := f.save(accountChange(remove, id, &homev1.Account{}))
	var kinds []string
	for _, c := range set.GetChanges() {
		record := c.GetRecord().ProtoReflect()
		kinds = append(kinds, string(record.WhichOneof(record.Descriptor().Oneofs().ByName("kind")).Name()))
		if c.GetOperation() != remove {
			t.Errorf("got %v, want only deletes", c)
		}
	}
	if len(kinds) != 3 || kinds[0] != "reimbursement" || kinds[1] != "transaction" || kinds[2] != "account" {
		t.Errorf("deleted %v", kinds)
	}
	f.transaction(deposit)
}

func TestADisabledAccountOnlyTakesBackItsOwnTransactions(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	id := newID()
	f.save(accountChange(create, id, card()))
	kept := f.spend(id, "2026-12-05", "", expense, 50_00)
	elsewhere := f.spend(f.cad, "2026-12-06", "", expense, 20_00)
	f.save(accountChange(update, id, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on"))
	disabled := homev1.Error_CODE_ACCOUNT_DISABLED

	f.refuse(change(create, newID(), &homev1.Transaction{HappenedOn: "2026-12-07", Type: expense, AccountId: id}), disabled, "account_id")
	f.refuse(change(update, elsewhere, &homev1.Transaction{AccountId: id}, "account_id"), disabled, "account_id")

	f.save(change(update, kept, &homev1.Transaction{Payee: "Diner"}, "payee"))
	was := f.transaction(kept)
	f.save(change(update, kept, &homev1.Transaction{AccountId: f.cad}, "account_id"))
	f.save(change(update, kept, &homev1.Transaction{AccountId: id}, "account_id"))
	f.save(change(remove, kept, &homev1.Transaction{}))
	f.save(change(create, kept, was))
	if got := f.transaction(kept); !proto.Equal(got, was) {
		t.Errorf("got %v, want %v", got, was)
	}
}

func TestRulesForCategories(t *testing.T) {
	f := setUp(t)
	pets, food := newID(), newID()
	set1 := f.save(categoryChange(create, pets, &homev1.Category{Type: expense, Name: " Pets ", Icon: "paw"}))
	f.save(categoryChange(create, food, &homev1.Category{Type: expense, ParentId: &pets, Name: "Food"}))
	if got := set1.GetChanges()[0].GetRecord().GetCategory(); got.GetName() != "Pets" || got.GetDefaultPosition() != int32(len(builtinExpenses)) {
		t.Errorf("got %v, want it last", got)
	}
	add := func(c *homev1.Category) *homev1.Change { return categoryChange(create, newID(), c) }
	housing, nowhere := "housing", newID()
	const invalid, readOnly, duplicate = homev1.Error_CODE_INVALID, homev1.Error_CODE_READ_ONLY, homev1.Error_CODE_DUPLICATE_NAME

	for name, test := range map[string]struct {
		change *homev1.Change
		code   homev1.Error_Code
		field  string
	}{
		"blank name":                 {add(&homev1.Category{Type: expense}), homev1.Error_CODE_REQUIRED, "name"},
		"no type":                    {add(&homev1.Category{Name: "New"}), homev1.Error_CODE_REQUIRED, "type"},
		"same name":                  {add(&homev1.Category{Type: expense, Name: "HOUSING"}), duplicate, "name"},
		"renamed to the same name":   {categoryChange(update, pets, &homev1.Category{Name: "travel"}, "name"), duplicate, "name"},
		"same name in the category":  {add(&homev1.Category{Type: expense, ParentId: &pets, Name: "food"}), duplicate, "name"},
		"unknown category":           {add(&homev1.Category{Type: expense, ParentId: &nowhere, Name: "New"}), homev1.Error_CODE_NOT_FOUND, "parent_id"},
		"inside a subcategory":       {add(&homev1.Category{Type: expense, ParentId: &food, Name: "New"}), invalid, "parent_id"},
		"category of the other type": {add(&homev1.Category{Type: income, ParentId: &housing, Name: "New"}), invalid, "type"},
		"subcategory with an icon":   {add(&homev1.Category{Type: expense, ParentId: &housing, Name: "New", Icon: "paw"}), invalid, "icon"},
		"built in":                   {add(&homev1.Category{Type: expense, Name: "New", Builtin: true}), readOnly, "builtin"},
		"built in, renamed":          {categoryChange(update, housing, &homev1.Category{Name: "Home"}, "name"), readOnly, "name"},
		"built in, removed":          {categoryChange(remove, housing, &homev1.Category{}), readOnly, "id"},
		"moved to another category":  {categoryChange(update, food, &homev1.Category{ParentId: &housing}, "parent_id"), readOnly, "parent_id"},
	} {
		t.Run(name, func(t *testing.T) {
			f.t = t
			f.refuse(test.change, test.code, test.field)
		})
	}
	f.t = t

	f.save(
		add(&homev1.Category{Type: income, Name: "Housing"}),
		categoryChange(update, housing, &homev1.Category{Hidden: true, CustomPosition: proto.Int32(3)}, "hidden", "custom_position"),
		categoryChange(update, pets, &homev1.Category{Name: "PETS"}, "name"),
	)
	if got := f.category(housing); !got.GetHidden() || got.GetCustomPosition() != 3 || got.GetName() != "Housing" {
		t.Errorf("got %v", got)
	}
}

func TestRemovingCategoriesKeepsTheirTransactions(t *testing.T) {
	f := setUp(t)
	pets, food, toys := newID(), newID(), newID()
	f.save(
		categoryChange(create, pets, &homev1.Category{Type: expense, Name: "Pets"}),
		categoryChange(create, food, &homev1.Category{Type: expense, ParentId: &pets, Name: "Food"}),
		categoryChange(create, toys, &homev1.Category{Type: expense, ParentId: &pets, Name: "Toys"}),
	)
	inPets, inFood, inToys := f.spend(f.cad, "2026-12-01", pets, expense, 1), f.spend(f.cad, "2026-12-01", food, expense, 1), f.spend(f.cad, "2026-12-01", toys, expense, 1)

	f.save(categoryChange(remove, food, &homev1.Category{}))
	if got := f.transaction(inFood).GetCategoryId(); got != pets {
		t.Errorf("category = %q, want the one it was in", got)
	}
	f.save(categoryChange(remove, pets, &homev1.Category{}))
	for _, id := range []string{inPets, inFood, inToys} {
		if got := f.transaction(id); got.CategoryId != nil {
			t.Errorf("got %v, want it uncategorized", got)
		}
	}
	f.refuse(categoryChange(update, toys, &homev1.Category{Name: "Gone"}, "name"), homev1.Error_CODE_NOT_FOUND, "id")
}

func TestAHouseholdsOwnCategoryWinsOverANewBuiltinOne(t *testing.T) {
	path := filepath.Join(t.TempDir(), "household.db")
	s, err := Open(t.Context(), path, home)
	if err != nil {
		t.Fatal(err)
	}
	own := newID()
	for _, statement := range []string{
		"DELETE FROM categories WHERE parent_id = 'travel'",
		"UPDATE categories SET id = '" + own + "', builtin = 0 WHERE id = 'travel'",
	} {
		if _, err := s.sql.ExecContext(t.Context(), statement); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if s, err = Open(t.Context(), path, home); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	f := &fixture{Store: s, t: t}
	if got := f.category(own); got.GetName() != "Travel" || got.GetBuiltin() {
		t.Errorf("got %v", got)
	}
}

func TestRulesForSettings(t *testing.T) {
	f := setUp(t)
	invalid := homev1.Error_CODE_INVALID
	f.refuse(householdChange(&homev1.HouseholdSettings{Currency: homev1.Currency_CURRENCY_USD}, "currency"), homev1.Error_CODE_READ_ONLY, "currency")
	f.refuse(householdChange(&homev1.HouseholdSettings{TimeZone: "Europe/London"}, "time_zone"), homev1.Error_CODE_READ_ONLY, "time_zone")
	f.refuse(householdChange(&homev1.HouseholdSettings{StartFrom: proto.String("2026-13")}, "start_from"), invalid, "start_from")
	f.refuse(householdChange(&homev1.HouseholdSettings{StartSkips: []homev1.Page{99}}, "start_skips"), invalid, "start_skips")
	f.refuse(householdChange(&homev1.HouseholdSettings{}, "category_suggestion"), invalid, "category_suggestion")
	f.refuse(householdChange(&homev1.HouseholdSettings{CategorySuggestion: 99}, "category_suggestion"), invalid, "category_suggestion")
	f.refuse(memberChange(editor.UserID, &homev1.MemberSettings{}, "category_sort"), homev1.Error_CODE_NOT_ALLOWED, "id")
	f.save(householdChange(&homev1.HouseholdSettings{TimeZone: home.TimeZone, StartFrom: proto.String("this-year")}, "time_zone", "start_from"))
}

func TestViewersCanOnlyChangeTheirOwnSettings(t *testing.T) {
	f := setUp(t)
	accounts, invite := homev1.SetupStep_SETUP_STEP_ACCOUNTS, homev1.SetupStep_SETUP_STEP_INVITE
	byName := &homev1.MemberSettings{
		CategorySort:            homev1.CategorySort_CATEGORY_SORT_NAME,
		ReportHiddenCategoryIds: []string{"travel", "gone"},
	}
	res := f.commit(viewer, memberChange(viewer.UserID, byName, "category_sort", "report_hidden_category_ids"))
	got := res.GetChangeSet().GetChanges()[0]
	if hidden := got.GetRecord().GetMemberSettings().GetReportHiddenCategoryIds(); got.GetOperation() != create || len(hidden) != 1 || hidden[0] != "travel" {
		t.Errorf("got %v", got)
	}
	marked := &homev1.MemberSettings{SetupStepsDone: []homev1.SetupStep{invite, accounts, invite}}
	res = f.commit(viewer, memberChange(viewer.UserID, marked, "setup_steps_done"))
	settings := res.GetChangeSet().GetChanges()[0].GetRecord().GetMemberSettings()
	if got := settings.GetSetupStepsDone(); !slices.Equal(got, []homev1.SetupStep{accounts, invite}) || len(settings.GetReportHiddenCategoryIds()) != 1 {
		t.Errorf("got %v", settings)
	}
	unknown := &homev1.MemberSettings{SetupStepsDone: []homev1.SetupStep{99}}
	res = f.commit(viewer, memberChange(viewer.UserID, unknown, "setup_steps_done"))
	if got := res.GetResults()[0].GetErrors(); len(got) != 1 || got[0].GetCode() != homev1.Error_CODE_INVALID {
		t.Errorf("got %v", got)
	}
	req := &homev1.CommitRequest{CommitId: newID(), Changes: []*homev1.Change{
		memberChange(viewer.UserID, byName, "category_sort"), categoryChange(update, "travel", &homev1.Category{Hidden: true}, "hidden"),
	}}
	if _, err := f.Commit(t.Context(), viewer, req); err != ErrReadOnly {
		t.Errorf("got %v, want it refused", err)
	}
}

func TestCatchingUpRepeatsSetupChanges(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	f.add(expense, 1, 0)
	state, err := f.State(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	account, pets, food := newID(), newID(), newID()
	sortBy := func(sort homev1.CategorySort) *homev1.Change {
		return memberChange(owner.UserID, &homev1.MemberSettings{CategorySort: sort}, "category_sort")
	}
	live := []*homev1.ChangeSet{
		f.save(accountChange(create, account, card())),
		f.save(categoryChange(create, pets, &homev1.Category{Type: expense, Name: "Pets"}),
			categoryChange(create, food, &homev1.Category{Type: expense, ParentId: &pets, Name: "Food"})),
		f.save(categoryChange(update, food, &homev1.Category{CustomPosition: proto.Int32(2), Hidden: true}, "custom_position", "hidden")),
		f.save(sortBy(homev1.CategorySort_CATEGORY_SORT_NAME)),
		f.save(sortBy(homev1.CategorySort_CATEGORY_SORT_CUSTOM)),
		f.save(memberChange(owner.UserID, &homev1.MemberSettings{SetupStepsDone: []homev1.SetupStep{homev1.SetupStep_SETUP_STEP_TRANSFERS}}, "setup_steps_done")),
		f.save(householdChange(&homev1.HouseholdSettings{StartFrom: proto.String("2026"), StartSkips: []homev1.Page{homev1.Page_PAGE_NET_WORTH}}, "start_from", "start_skips")),
		f.save(householdChange(&homev1.HouseholdSettings{}, "start_from")),
		f.save(householdChange(&homev1.HouseholdSettings{CategorySuggestion: homev1.CategorySuggestion_CATEGORY_SUGGESTION_MOST_COMMON}, "category_suggestion")),
		f.save(change(create, newID(), &homev1.Transaction{HappenedOn: "2026-12-05", Type: expense, AccountId: account, CategoryId: &food})),
		f.save(categoryChange(remove, pets, &homev1.Category{})),
		f.save(accountChange(update, account, &homev1.Account{DisabledOn: proto.String("2026-12-22")}, "disabled_on")),
		f.save(accountChange(remove, account, &homev1.Account{})),
	}
	for skip := range live {
		loaded, err := f.Load(t.Context(), owner, state.Epoch, state.Seq+uint64(skip))
		if err != nil || loaded.Everything || len(loaded.ChangeSets) != len(live)-skip {
			t.Fatalf("got %d change sets (%v), want %d", len(loaded.ChangeSets), err, len(live)-skip)
		}
		for i, got := range loaded.ChangeSets {
			if want := live[skip+i]; !proto.Equal(got, want) {
				t.Errorf("change set %d:\n got %v\nwant %v", want.GetSeq(), got, want)
			}
		}
	}
}
