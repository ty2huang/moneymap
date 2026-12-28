package store

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	"github.com/ty2huang/moneymap/apps/server/internal/timezone"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	create = homev1.Operation_OPERATION_CREATE
	update = homev1.Operation_OPERATION_UPDATE
	remove = homev1.Operation_OPERATION_DELETE

	expense = homev1.Flow_FLOW_EXPENSE
	income  = homev1.Flow_FLOW_INCOME
)

var (
	home   = Household{ID: "h_test", Currency: "CAD", TimeZone: "America/Toronto"}
	owner  = member.Member{UserID: "u_1", HouseholdID: "h_test", Role: homev1.Role_ROLE_OWNER}
	editor = member.Member{UserID: "u_2", HouseholdID: "h_test", Role: homev1.Role_ROLE_EDITOR}
)

type fixture struct {
	*Store
	t        *testing.T
	cad, usd string
}

func setUp(t *testing.T) *fixture {
	t.Helper()
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "a folder", "household.db"), home)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	f := &fixture{Store: s, t: t, cad: newID(), usd: newID()}
	for id, currency := range map[string]string{f.cad: "CAD", f.usd: "USD"} {
		if err := db.New(s.sql).InsertAccount(t.Context(), db.InsertAccountParams{
			ID: id, Name: currency, Type: "chequing", Currency: currency, StartOn: "2026-01-01",
		}); err != nil {
			t.Fatal(err)
		}
	}
	return f
}

func (f *fixture) commit(m member.Member, changes ...*homev1.Change) *homev1.CommitResponse {
	f.t.Helper()
	res, err := f.Commit(f.t.Context(), m, &homev1.CommitRequest{CommitId: newID(), Changes: changes})
	if err != nil {
		f.t.Fatal(err)
	}
	return res
}

func (f *fixture) save(changes ...*homev1.Change) *homev1.ChangeSet {
	f.t.Helper()
	res := f.commit(owner, changes...)
	for i, result := range res.GetResults() {
		if !result.GetSaved() {
			f.t.Fatalf("change %d wasn't saved: %v", i, result.GetErrors())
		}
	}
	return res.GetChangeSet()
}

func (f *fixture) refuse(change *homev1.Change, code homev1.Error_Code, field string) *homev1.Error {
	f.t.Helper()
	res := f.commit(owner, change)
	result := res.GetResults()[0]
	if result.GetSaved() || len(result.GetErrors()) != 1 || res.GetChangeSet() != nil {
		f.t.Fatalf("got %v, want one error and nothing saved", res)
	}
	problem := result.GetErrors()[0]
	if problem.GetCode() != code || problem.GetField() != field {
		f.t.Fatalf("got %v, want %v on %s", problem, code, field)
	}
	return problem
}

func (f *fixture) transaction(id string) *homev1.Transaction {
	f.t.Helper()
	row, err := db.New(f.sql).GetTransaction(f.t.Context(), id)
	if err != nil {
		f.t.Fatal(err)
	}
	return transactionRecord(row).GetTransaction()
}

func (f *fixture) add(flow homev1.Flow, cents, reimbursable int64) string {
	f.t.Helper()
	id := newID()
	f.save(change(create, id, &homev1.Transaction{
		HappenedOn: "2026-12-05", Type: flow, AccountId: f.cad, AmountCents: &cents, ReimbursableCents: reimbursable,
	}))
	return id
}

func change(op homev1.Operation, id string, t *homev1.Transaction, names ...string) *homev1.Change {
	c := &homev1.Change{Operation: op, Record: &homev1.Record{Id: id, Kind: &homev1.Record_Transaction{Transaction: t}}}
	if len(names) > 0 {
		c.Fields = &fieldmaskpb.FieldMask{Paths: names}
	}
	return c
}

func linkChange(op homev1.Operation, id, expenseID, depositID string, cents int64, names ...string) *homev1.Change {
	c := &homev1.Change{Operation: op, Record: &homev1.Record{Id: id, Kind: &homev1.Record_Reimbursement{
		Reimbursement: &homev1.Reimbursement{ExpenseId: expenseID, DepositId: depositID, AmountCents: cents},
	}}}
	if len(names) > 0 {
		c.Fields = &fieldmaskpb.FieldMask{Paths: names}
	}
	return c
}

func TestTwoPeopleEditingDifferentCellsKeepBothEdits(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 0)
	f.commit(owner, change(update, id, &homev1.Transaction{Payee: "Greenleaf Market"}, "payee"))
	f.commit(editor, change(update, id, &homev1.Transaction{AmountCents: proto.Int64(1250)}, "amount_cents"))

	got := f.transaction(id)
	if got.GetPayee() != "Greenleaf Market" || got.GetAmountCents() != 1250 || got.GetHappenedOn() != "2026-12-05" {
		t.Errorf("got %v", got)
	}
}

func TestMissingFieldNamedInAnUpdateBecomesBlank(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 0)
	f.save(change(update, id, &homev1.Transaction{}, "amount_cents"))
	if got := f.transaction(id); got.AmountCents != nil {
		t.Errorf("amount = %d, want blank", got.GetAmountCents())
	}
	f.refuse(change(update, id, &homev1.Transaction{}, "happened_on"), homev1.Error_CODE_REQUIRED, "happened_on")
}

func TestRulesForTransactions(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 400)
	set := func(t *homev1.Transaction, names ...string) *homev1.Change { return change(update, id, t, names...) }
	salary := "income.employment.salary"

	for name, test := range map[string]struct {
		change *homev1.Change
		code   homev1.Error_Code
		field  string
	}{
		"impossible date":        {set(&homev1.Transaction{HappenedOn: "2026-02-30"}, "happened_on"), homev1.Error_CODE_INVALID, "happened_on"},
		"negative amount":        {set(&homev1.Transaction{AmountCents: proto.Int64(-5)}, "amount_cents"), homev1.Error_CODE_INVALID, "amount_cents"},
		"zero amount":            {set(&homev1.Transaction{AmountCents: proto.Int64(0)}, "amount_cents"), homev1.Error_CODE_INVALID, "amount_cents"},
		"unknown account":        {set(&homev1.Transaction{AccountId: newID()}, "account_id"), homev1.Error_CODE_NOT_FOUND, "account_id"},
		"unknown category":       {set(&homev1.Transaction{CategoryId: proto.String("nope")}, "category_id"), homev1.Error_CODE_NOT_FOUND, "category_id"},
		"category of other type": {set(&homev1.Transaction{CategoryId: &salary}, "category_id"), homev1.Error_CODE_INVALID, "category_id"},
		"reimbursable too high":  {set(&homev1.Transaction{ReimbursableCents: 1001}, "reimbursable_cents"), homev1.Error_CODE_REIMBURSABLE_TOO_HIGH, "reimbursable_cents"},
		"amount too low":         {set(&homev1.Transaction{AmountCents: proto.Int64(399)}, "amount_cents"), homev1.Error_CODE_REIMBURSABLE_TOO_HIGH, "amount_cents"},
		"unknown field":          {set(&homev1.Transaction{}, "colour"), homev1.Error_CODE_INVALID, "colour"},
		"no fields":              {set(&homev1.Transaction{}), homev1.Error_CODE_REQUIRED, "fields"},
		"missing row":            {change(update, newID(), &homev1.Transaction{}, "payee"), homev1.Error_CODE_NOT_FOUND, "id"},
		"id already used":        {change(create, id, &homev1.Transaction{}), homev1.Error_CODE_INVALID, "id"},
		"id isn't a UUID":        {change(create, "t_1", &homev1.Transaction{}), homev1.Error_CODE_INVALID, "id"},
	} {
		t.Run(name, func(t *testing.T) {
			f.t = t
			f.refuse(test.change, test.code, test.field)
		})
	}
}

func TestBecomingIncomeClearsWhatWasReimbursable(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 400)
	f.save(change(update, id, &homev1.Transaction{Type: income}, "type"))
	if got := f.transaction(id).GetReimbursableCents(); got != 0 {
		t.Errorf("reimbursable = %d, want 0", got)
	}
}

func TestLinksKeepTransactionsHonest(t *testing.T) {
	f := setUp(t)
	spent, other, deposit := f.add(expense, 1000, 300), f.add(expense, 900, 0), f.add(income, 800, 0)
	link := newID()
	set := f.save(linkChange(create, link, spent, deposit, 500))
	if len(set.GetChanges()) != 2 || f.transaction(spent).GetReimbursableCents() != 500 {
		t.Errorf("being paid back more than expected should raise the reimbursable part: %v", set)
	}

	set1 := func(id string, t *homev1.Transaction, name string) *homev1.Change { return change(update, id, t, name) }
	linked := homev1.Error_CODE_ALREADY_LINKED
	if e := f.refuse(set1(spent, &homev1.Transaction{ReimbursableCents: 499}, "reimbursable_cents"), linked, "reimbursable_cents"); e.GetLimitCents() != 500 {
		t.Errorf("limit = %d, want 500", e.GetLimitCents())
	}
	f.refuse(set1(spent, &homev1.Transaction{AmountCents: proto.Int64(499)}, "amount_cents"), linked, "amount_cents")
	f.refuse(set1(spent, &homev1.Transaction{Type: income}, "type"), linked, "type")
	f.refuse(set1(deposit, &homev1.Transaction{AmountCents: proto.Int64(499)}, "amount_cents"), linked, "amount_cents")
	f.refuse(set1(deposit, &homev1.Transaction{Type: expense}, "type"), linked, "type")
	f.refuse(set1(deposit, &homev1.Transaction{AccountId: f.usd}, "account_id"), homev1.Error_CODE_CURRENCY_MISMATCH, "account_id")

	if e := f.refuse(linkChange(create, newID(), other, deposit, 301), homev1.Error_CODE_LINK_TOO_HIGH, "amount_cents"); e.GetLimitCents() != 300 || e.GetRelatedId() != deposit {
		t.Errorf("got %v, want 300 left on the deposit", e)
	}
	f.refuse(linkChange(create, newID(), spent, deposit, 1), homev1.Error_CODE_INVALID, "expense_id")
	f.refuse(linkChange(create, newID(), deposit, spent, 1), homev1.Error_CODE_INVALID, "expense_id")
	f.refuse(linkChange(update, link, other, deposit, 1, "expense_id"), homev1.Error_CODE_READ_ONLY, "expense_id")
	for _, amount := range []int64{800, 100} {
		f.save(linkChange(update, link, "", "", amount, "amount_cents"))
		if got := f.transaction(spent).GetReimbursableCents(); got != 800 {
			t.Errorf("reimbursable = %d with %d linked, want it raised to 800 and kept there", got, amount)
		}
	}
	f.save(linkChange(remove, link, "", "", 0))
	if got := f.transaction(spent).GetReimbursableCents(); got != 800 {
		t.Errorf("reimbursable = %d after unlinking, want 800", got)
	}

	abroad := newID()
	f.save(change(create, abroad, &homev1.Transaction{HappenedOn: "2026-12-06", Type: income, AccountId: f.usd, AmountCents: proto.Int64(100)}))
	f.refuse(linkChange(create, newID(), other, abroad, 1), homev1.Error_CODE_CURRENCY_MISMATCH, "deposit_id")
}

func TestDeletingAndUndoingBringsBackLinks(t *testing.T) {
	f := setUp(t)
	spent, deposit, link := f.add(expense, 1000, 500), f.add(income, 500, 0), newID()
	f.save(linkChange(create, link, spent, deposit, 500))
	was := f.transaction(spent)

	set := f.save(change(remove, spent, &homev1.Transaction{}))
	if len(set.GetChanges()) != 2 || set.GetChanges()[0].GetRecord().GetReimbursement() == nil {
		t.Fatalf("want the link deleted, then the transaction: %v", set)
	}
	f.save(change(create, spent, was), linkChange(create, link, spent, deposit, 500))
	if !proto.Equal(f.transaction(spent), was) {
		t.Errorf("got %v, want %v", f.transaction(spent), was)
	}
}

func TestUndoLeavesWhatSomeoneElseChanged(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 0)
	added := f.transaction(id)
	f.commit(owner, change(update, id, &homev1.Transaction{Payee: "Mine"}, "payee"))
	f.commit(editor, change(update, id, &homev1.Transaction{Payee: "Theirs"}, "payee"))

	undo := change(update, id, &homev1.Transaction{Payee: ""}, "payee")
	undo.Expected = &homev1.Record{Kind: &homev1.Record_Transaction{Transaction: &homev1.Transaction{Payee: "Mine"}}}
	f.refuse(undo, homev1.Error_CODE_CHANGED_SINCE, "payee")

	undoAdd := change(remove, id, &homev1.Transaction{})
	undoAdd.Expected = &homev1.Record{Kind: &homev1.Record_Transaction{Transaction: added}}
	f.refuse(undoAdd, homev1.Error_CODE_CHANGED_SINCE, "payee")
	undoAdd.Expected = &homev1.Record{Kind: &homev1.Record_Transaction{Transaction: f.transaction(id)}}
	f.save(undoAdd)
}

func TestBadRowsAreLeftOutUnlessAllOrNothing(t *testing.T) {
	f := setUp(t)
	row := func(date string) *homev1.Change {
		return change(create, newID(), &homev1.Transaction{HappenedOn: date, Type: expense, AccountId: f.cad})
	}
	req := &homev1.CommitRequest{CommitId: newID(), Changes: []*homev1.Change{row("2026-12-01"), row("soon")}, AllOrNothing: true}
	res, err := f.Commit(t.Context(), owner, req)
	if err != nil || res.GetResults()[0].GetSaved() || res.GetChangeSet() != nil {
		t.Fatalf("all or nothing saved something: %v %v", res, err)
	}
	res = f.commit(owner, req.GetChanges()...)
	if !res.GetResults()[0].GetSaved() || res.GetResults()[1].GetSaved() || len(res.GetChangeSet().GetChanges()) != 1 {
		t.Errorf("want only the good row saved: %v", res)
	}
}

func TestSendingACommitTwiceSavesItOnce(t *testing.T) {
	f := setUp(t)
	id := newID()
	req := &homev1.CommitRequest{CommitId: newID(), Changes: []*homev1.Change{
		change(create, id, &homev1.Transaction{HappenedOn: "2026-12-01", Type: expense, AccountId: f.cad, Payee: "First"}),
		change(create, "bad", &homev1.Transaction{}),
	}}
	first, err := f.Commit(t.Context(), owner, req)
	if err != nil {
		t.Fatal(err)
	}
	f.save(change(update, id, &homev1.Transaction{Payee: "Later"}, "payee"))
	again, err := f.Commit(t.Context(), owner, req)
	if err != nil || !proto.Equal(first, again) {
		t.Errorf("got %v (%v), want %v", again, err, first)
	}
	if _, err := f.Commit(t.Context(), editor, req); !errors.Is(err, ErrBadCommit) {
		t.Errorf("someone else's commit_id: %v", err)
	}
}

func TestCatchingUpRepeatsTheLiveUpdates(t *testing.T) {
	f := setUp(t)
	f.add(expense, 1, 0)
	state, err := f.State(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}

	spent, deposit, link := newID(), newID(), newID()
	category := "travel.hotels"
	live := []*homev1.ChangeSet{
		f.save(
			change(create, spent, &homev1.Transaction{HappenedOn: "2026-12-01", Type: expense, AccountId: f.cad, AmountCents: proto.Int64(900)}),
			change(update, spent, &homev1.Transaction{CategoryId: &category, Payee: "Inn"}, "category_id", "payee"),
		),
		f.save(change(create, deposit, &homev1.Transaction{HappenedOn: "2026-12-02", Type: income, AccountId: f.cad, AmountCents: proto.Int64(900)})),
		f.save(linkChange(create, link, spent, deposit, 300)),
		f.save(linkChange(update, link, "", "", 400, "amount_cents"), change(update, spent, &homev1.Transaction{}, "category_id")),
		f.save(change(remove, spent, &homev1.Transaction{})),
		f.save(change(create, spent, &homev1.Transaction{HappenedOn: "2026-12-03", Type: expense, AccountId: f.cad})),
		f.save(change(update, spent, &homev1.Transaction{Description: "Back"}, "description")),
	}
	for skip := range live {
		loaded, err := f.Load(t.Context(), editor, state.Epoch, state.Seq+uint64(skip))
		if err != nil {
			t.Fatal(err)
		}
		if loaded.Everything || len(loaded.ChangeSets) != len(live)-skip {
			t.Fatalf("got %d change sets (everything: %v), want %d", len(loaded.ChangeSets), loaded.Everything, len(live)-skip)
		}
		for i, got := range loaded.ChangeSets {
			if want := live[skip+i]; !proto.Equal(got, want) {
				t.Errorf("change set %d:\n got %v\nwant %v", want.GetSeq(), got, want)
			}
		}
	}
	for name, ask := range map[string]struct {
		epoch string
		since uint64
	}{"nothing yet": {state.Epoch, 0}, "restored": {"old", state.Seq}, "from the future": {state.Epoch, 1000}} {
		if loaded, err := f.Load(t.Context(), editor, ask.epoch, ask.since); err != nil || !loaded.Everything {
			t.Errorf("%s: want everything, got %v (%v)", name, loaded, err)
		}
	}
}

func TestEveryRequestChecksTheMember(t *testing.T) {
	f := setUp(t)
	viewer, stranger := owner, owner
	viewer.Role = homev1.Role_ROLE_VIEWER
	stranger.HouseholdID = "h_other"
	req := &homev1.CommitRequest{CommitId: newID()}

	if _, err := f.Commit(t.Context(), viewer, req); !errors.Is(err, ErrReadOnly) {
		t.Errorf("viewer commit: %v", err)
	}
	if _, err := f.Load(t.Context(), viewer, "", 0); err != nil {
		t.Errorf("viewer load: %v", err)
	}
	_, commitErr := f.Commit(t.Context(), stranger, req)
	_, loadErr := f.Load(t.Context(), stranger, "", 0)
	_, stateErr := f.State(t.Context(), stranger)
	for _, err := range []error{commitErr, loadErr, stateErr} {
		if !errors.Is(err, ErrWrongHousehold) {
			t.Errorf("another household: %v", err)
		}
	}
}

func offsetAt(clock []timezone.Span, at time.Time) int {
	offset := 0
	for _, span := range clock {
		if !span.Since.After(at) {
			offset = span.Offset
		}
	}
	return offset
}

func TestTodayFollowsTheHouseholdsTimeZone(t *testing.T) {
	f := setUp(t)
	f.now = func() time.Time { return time.Date(2026, 12, 23, 3, 0, 0, 0, time.UTC) }
	if state, err := f.State(t.Context(), owner); err != nil || state.Today != "2026-12-22" || offsetAt(state.Clock, f.now()) != -5*3600 {
		t.Errorf("got %v (%v), want 2026-12-22 at -05:00", state, err)
	}
	f.add(expense, 1, 0)
	before, _ := f.State(t.Context(), owner)
	backedUp, err := f.Describe(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	f.now = func() time.Time { return time.Date(2026, 12, 23, 4, 0, 0, 0, time.UTC) }
	if err := f.SetTimeZone(t.Context(), "Europe/London"); err != nil {
		t.Fatal(err)
	}
	if state, err := f.State(t.Context(), owner); err != nil || state.Today != "2026-12-23" || offsetAt(state.Clock, f.now()) != 0 || state.Epoch != before.Epoch {
		t.Errorf("after moving to London: %v (%v), before: %v", state, err, before)
	}
	loaded, err := f.Load(t.Context(), owner, before.Epoch, before.Seq)
	if err != nil || loaded.Everything || len(loaded.ChangeSets) != 1 {
		t.Fatalf("an app that was here before gets %v (%v)", loaded, err)
	}
	if got := loaded.ChangeSets[0].GetChanges()[0].GetRecord().GetHouseholdSettings().GetTimeZone(); got != "Europe/London" {
		t.Errorf("it's told that the time zone is %s", got)
	}
	records, err := f.Describe(t.Context())
	if err != nil || records.Version == backedUp.Version {
		t.Errorf("a backup made before counts as up to date (%v)", err)
	}
	copied := filepath.Join(t.TempDir(), "copy.db")
	if err := f.Snapshot(t.Context(), copied); err != nil {
		t.Fatal(err)
	}
	contents, err := PrepareRestored(t.Context(), copied, home, false)
	if want := time.Date(2026, 12, 23, 3, 0, 0, 0, time.UTC); err != nil || !contents.LastChange.Equal(want) {
		t.Errorf("the last change was at %v (%v), not %v", contents.LastChange, err, want)
	}
	for _, zone := range []string{"", "Local", "Mars/Base"} {
		if err := f.SetTimeZone(t.Context(), zone); err == nil {
			t.Errorf("%q was taken as a time zone", zone)
		}
	}
}

func TestATimeZoneAloneLeavesTheRecordsUntouched(t *testing.T) {
	f := setUp(t)
	if err := f.SetTimeZone(t.Context(), "Europe/London"); err != nil {
		t.Fatal(err)
	}
	if records, err := f.Describe(t.Context()); err != nil || !records.IsUntouched {
		t.Errorf("got %v (%v)", records, err)
	}
	f.add(expense, 1, 0)
	if records, err := f.Describe(t.Context()); err != nil || records.IsUntouched {
		t.Errorf("after an expense: %v (%v)", records, err)
	}
}

func TestTheSampleUsesTheHouseholdsOwnFastFood(t *testing.T) {
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), home)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if _, err := s.sql.ExecContext(t.Context(), "UPDATE categories SET id = 'own', name = 'FAST FOOD', builtin = 0 WHERE id = 'food-and-drink.fast-food'"); err != nil {
		t.Fatal(err)
	}
	if added, err := s.AddSample(t.Context(), owner); err != nil || !added {
		t.Errorf("got %v (%v), want the whole sample", added, err)
	}
}

func TestRecordsSurviveReopening(t *testing.T) {
	path := filepath.Join(t.TempDir(), "household.db")
	ctx := context.Background()
	open := func(h Household) (*Store, error) { return Open(ctx, path, h) }
	s, err := open(home)
	if err != nil {
		t.Fatal(err)
	}
	if added, err := s.AddSample(ctx, owner); err != nil || !added {
		t.Fatalf("sample: %v %v", added, err)
	}
	before, err := s.Load(ctx, owner, "", 0)
	if err != nil {
		t.Fatal(err)
	}
	stateBefore, _ := s.State(ctx, owner)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}

	other := home
	other.ID = "h_other"
	if s, err := open(other); err == nil {
		_ = s.Close()
		t.Error("opened another household's database")
	}
	if s, err = open(home); err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	if added, err := s.AddSample(ctx, owner); err != nil || added {
		t.Errorf("sample added twice: %v %v", added, err)
	}
	after, err := s.Load(ctx, owner, "", 0)
	if err != nil || len(after.Records) != len(before.Records) || len(after.Records) < 300 {
		t.Errorf("got %d records (%v), had %d", len(after.Records), err, len(before.Records))
	}
	if state, _ := s.State(ctx, owner); state.Epoch != stateBefore.Epoch || state.Seq != stateBefore.Seq {
		t.Errorf("state = %v, was %v", state, stateBefore)
	}
}

func TestRetryingACommitThatSavedNothingDoesNotSaveItLater(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 0)
	missing := newID()
	badRow := change(create, missing, &homev1.Transaction{HappenedOn: "soon", Type: expense, AccountId: f.cad})
	for name, req := range map[string]*homev1.CommitRequest{
		"nothing different": {Changes: []*homev1.Change{change(update, id, &homev1.Transaction{Payee: ""}, "payee")}},
		"refused":           {Changes: []*homev1.Change{change(update, missing, &homev1.Transaction{Payee: "Late"}, "payee")}},
		"all or nothing": {AllOrNothing: true, Changes: []*homev1.Change{
			change(update, id, &homev1.Transaction{Payee: "Partly"}, "payee"), badRow,
		}},
	} {
		t.Run(name, func(t *testing.T) {
			f.t = t
			req.CommitId = newID()
			first, err := f.Commit(t.Context(), owner, req)
			if err != nil || first.GetChangeSet() != nil {
				t.Fatalf("got %v (%v), want nothing saved", first, err)
			}
			f.commit(editor, change(update, id, &homev1.Transaction{Payee: "Newer"}, "payee"))
			again, err := f.Commit(t.Context(), owner, req)
			if err != nil || !proto.Equal(first, again) {
				t.Errorf("got %v (%v), want %v", again, err, first)
			}
			if got := f.transaction(id).GetPayee(); got != "Newer" {
				t.Errorf("payee = %q, want the newer edit", got)
			}
			f.commit(editor, change(update, id, &homev1.Transaction{Payee: ""}, "payee"))
		})
	}
}

func TestRetryingAnOldCommitRepeatsItsAnswer(t *testing.T) {
	f := setUp(t)
	id, other := newID(), f.add(expense, 5, 0)
	req := &homev1.CommitRequest{CommitId: newID(), Changes: []*homev1.Change{
		change(create, id, &homev1.Transaction{HappenedOn: "2026-12-01", Type: expense, AccountId: f.cad, Payee: "First"}),
	}}
	first, err := f.Commit(t.Context(), owner, req)
	if err != nil {
		t.Fatal(err)
	}
	f.save(change(update, id, &homev1.Transaction{Payee: "Second"}, "payee"), change(update, other, &homev1.Transaction{Payee: "Other"}, "payee"))
	f.save(change(remove, other, &homev1.Transaction{}))
	f.save(change(remove, id, &homev1.Transaction{}))
	f.save(change(create, id, &homev1.Transaction{HappenedOn: "2026-12-09", Type: income, AccountId: f.usd}))
	again, err := f.Commit(t.Context(), owner, req)
	if err != nil || !proto.Equal(first, again) {
		t.Errorf("got %v (%v), want %v", again, err, first)
	}
}

func TestCatchingUpOnALotLoadsEverything(t *testing.T) {
	f := setUp(t)
	f.add(expense, 1, 0)
	state, err := f.State(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}
	rows := make([]*homev1.Change, 1000)
	for i := range rows {
		rows[i] = change(create, newID(), &homev1.Transaction{
			HappenedOn: "2026-12-01", Type: expense, AccountId: f.cad, Description: strings.Repeat("x", maxDescription),
		})
	}
	f.save(rows...)
	loaded, err := f.Load(t.Context(), editor, state.Epoch, state.Seq)
	if err != nil || !loaded.Everything {
		t.Errorf("want everything, got %d change sets (%v)", len(loaded.ChangeSets), err)
	}
}

func TestAnInterruptedSampleCanBeAddedAgain(t *testing.T) {
	s, err := Open(t.Context(), filepath.Join(t.TempDir(), "household.db"), home)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = s.Close() }()
	run := func(statement string) {
		t.Helper()
		if _, err := s.sql.ExecContext(t.Context(), statement); err != nil {
			t.Fatal(err)
		}
	}
	run("CREATE TRIGGER interrupt BEFORE INSERT ON reimbursements BEGIN SELECT RAISE(ABORT, 'interrupted'); END")
	if added, err := s.AddSample(t.Context(), owner); err == nil || added {
		t.Fatalf("got %v (%v), want it interrupted", added, err)
	}
	run("DROP TRIGGER interrupt")
	if added, err := s.AddSample(t.Context(), owner); err != nil || !added {
		t.Errorf("got %v (%v), want the whole sample", added, err)
	}
}

func TestAnEditOfTooManyLargeRecordsSavesNothing(t *testing.T) {
	f := setUp(t)
	const rows = 1200
	description := strings.Repeat("€", maxDescription)
	var creates, updates []*homev1.Change
	for range rows {
		id := newID()
		creates = append(creates, change(create, id, &homev1.Transaction{
			HappenedOn: "2026-12-01", Type: expense, AccountId: f.cad, Description: description,
		}))
		updates = append(updates, change(update, id, &homev1.Transaction{Payee: "All of them"}, "payee"))
	}
	f.save(creates[:rows/2]...)
	f.save(creates[rows/2:]...)
	before, err := f.State(t.Context(), owner)
	if err != nil {
		t.Fatal(err)
	}

	_, err = f.Commit(t.Context(), owner, &homev1.CommitRequest{CommitId: newID(), Changes: updates})
	if !errors.Is(err, ErrBadCommit) {
		t.Errorf("got %v, want it refused", err)
	}
	if got := f.transaction(updates[0].GetRecord().GetId()).GetPayee(); got != "" {
		t.Errorf("payee = %q, want it unchanged", got)
	}
	if after, err := f.State(t.Context(), owner); err != nil || after.Epoch != before.Epoch || after.Seq != before.Seq {
		t.Errorf("state = %v (%v), was %v", after, err, before)
	}
	f.save(updates[:rows/2]...)
}
