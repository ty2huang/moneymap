package store

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"google.golang.org/protobuf/proto"

	"github.com/ty2huang/moneymap/apps/server/internal/member"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

func (f *fixture) historyOf(m member.Member, id string) *homev1.GetRecordHistoryResponse {
	f.t.Helper()
	answer, err := f.RecordHistory(f.t.Context(), m, id)
	if err != nil {
		f.t.Fatal(err)
	}
	return answer
}

// story says what happened in a few words, newest first.
func story(answer *homev1.GetRecordHistoryResponse) (lines []string) {
	for _, entry := range answer.GetEntries() {
		what := strings.Join(entry.GetChangedFields(), "+")
		switch {
		case entry.GetBefore() == nil:
			what = "created"
		case entry.GetAfter() == nil:
			what = "deleted"
		}
		record := entry.GetAfter()
		if record == nil {
			record = entry.GetBefore()
		}
		kind := kindIn(record).Descriptor().Name()
		lines = append(lines, fmt.Sprintf("%s %s %s", entry.GetUserId(), what, kind))
	}
	return lines
}

func wantStory(t *testing.T, answer *homev1.GetRecordHistoryResponse, want ...string) {
	t.Helper()
	if got := story(answer); !slices.Equal(got, want) {
		t.Errorf("got\n %s\nwant\n %s", strings.Join(got, "\n "), strings.Join(want, "\n "))
	}
}

func TestHistoryHasTheRecordBeforeAndAfterEachChange(t *testing.T) {
	f := setUp(t)
	id, other := f.add(expense, 1000, 0), f.add(expense, 5, 0)
	was := f.transaction(id)
	f.commit(editor, change(update, id, &homev1.Transaction{Payee: "Greenleaf Market", AmountCents: proto.Int64(1250)}, "payee", "amount_cents"))
	is := f.transaction(id)
	f.save(change(update, other, &homev1.Transaction{Payee: "Elsewhere"}, "payee"))
	f.save(change(remove, id, &homev1.Transaction{}))
	f.save(change(create, id, is))

	answer := f.historyOf(viewer, id)
	wantStory(t, answer, "u_1 created Transaction", "u_1 deleted Transaction", "u_2 amount_cents+payee Transaction", "u_1 created Transaction")
	if t.Failed() {
		return
	}
	edited, created := answer.GetEntries()[2], answer.GetEntries()[3]
	if !proto.Equal(edited.GetBefore().GetTransaction(), was) || !proto.Equal(edited.GetAfter().GetTransaction(), is) {
		t.Errorf("got %v and %v, want %v and %v", edited.GetBefore(), edited.GetAfter(), was, is)
	}
	if !proto.Equal(created.GetAfter().GetTransaction(), was) || !edited.GetAt().IsValid() || edited.GetAfter().GetVersion() != edited.GetSeq() {
		t.Errorf("got %v and %v", created, edited)
	}
}

func TestHistoryIncludesWhatBelongsToTheRecord(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	spent, deposit, link := f.add(expense, 1000, 0), f.add(income, 800, 0), newID()
	f.save(linkChange(create, link, spent, deposit, 300))
	f.save(linkChange(remove, link, spent, deposit, 300))
	wantStory(t, f.historyOf(owner, spent),
		"u_1 deleted Reimbursement", "u_1 reimbursable_cents Transaction", "u_1 created Reimbursement", "u_1 created Transaction")
	wantStory(t, f.historyOf(owner, deposit), "u_1 deleted Reimbursement", "u_1 created Reimbursement", "u_1 created Transaction")

	house, value := newID(), newID()
	f.save(assetChange(create, house, &homev1.Asset{Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE}))
	worth := &homev1.AssetValue{AssetId: house, ValuedOn: "2026-12-01", ValueCents: 500_000_00, Method: homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE}
	f.save(valueChange(create, value, worth))
	f.save(valueChange(update, value, &homev1.AssetValue{ValueCents: 510_000_00}, "value_cents"))
	f.save(assetChange(remove, house, &homev1.Asset{}))
	wantStory(t, f.historyOf(owner, house),
		"u_1 deleted Asset", "u_1 deleted AssetValue", "u_1 value_cents AssetValue", "u_1 created AssetValue", "u_1 created Asset")
}

func TestHistoryStartsFromRecordsThatWereAlwaysThere(t *testing.T) {
	f := setUp(t)
	f.save(accountChange(update, f.cad, &homev1.Account{Name: "Everyday"}, "name"))
	answer := f.historyOf(owner, f.cad)
	wantStory(t, answer, "u_1 name Account")
	if got := answer.GetEntries()[0].GetBefore().GetAccount().GetName(); got != "CAD" {
		t.Errorf("it was called %q", got)
	}
	wantStory(t, f.historyOf(owner, f.usd))
	wantStory(t, f.historyOf(owner, newID()))
}

func TestHistoryLeavesOutMembersSettings(t *testing.T) {
	f := setUp(t)
	f.save(memberChange(owner.UserID, &homev1.MemberSettings{CategorySort: homev1.CategorySort_CATEGORY_SORT_NAME}, "category_sort"))
	wantStory(t, f.historyOf(editor, owner.UserID))
}

func TestLongHistoryIsCut(t *testing.T) {
	f := setUp(t)
	id := f.add(expense, 1000, 0)
	for n := range maxHistoryEntries {
		f.save(change(update, id, &homev1.Transaction{Payee: fmt.Sprint(n)}, "payee"))
	}
	answer := f.historyOf(owner, id)
	if len(answer.GetEntries()) != maxHistoryEntries || !answer.GetHasOlder() {
		t.Fatalf("got %d entries, older: %v", len(answer.GetEntries()), answer.GetHasOlder())
	}
	if got := answer.GetEntries()[maxHistoryEntries-1].GetAfter().GetTransaction().GetPayee(); got != "0" {
		t.Errorf("the oldest is %q", got)
	}
}

func TestLongHistoryIsCutAcrossRecordsThatBelongTogether(t *testing.T) {
	f := setUpOn(t, "2026-12-22")
	house := newID()
	f.save(assetChange(create, house, &homev1.Asset{Name: "House", Type: homev1.AssetType_ASSET_TYPE_REAL_ESTATE}))
	values := []string{newID(), newID()}
	for i, value := range values {
		f.save(valueChange(create, value, &homev1.AssetValue{
			AssetId: house, ValuedOn: fmt.Sprintf("2026-12-0%d", i+1), Method: homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE,
		}))
	}
	for n := range maxHistoryEntries {
		if n%2 == 0 {
			f.save(assetChange(update, house, &homev1.Asset{Name: fmt.Sprint(n)}, "name"))
		} else {
			f.save(valueChange(update, values[n/2%2], &homev1.AssetValue{ValueCents: int64(n)}, "value_cents"))
		}
	}
	answer := f.historyOf(owner, house)
	entries := answer.GetEntries()
	if len(entries) != maxHistoryEntries || !answer.GetHasOlder() {
		t.Fatalf("got %d entries, older: %v", len(entries), answer.GetHasOlder())
	}
	for i, entry := range entries {
		n := maxHistoryEntries - 1 - i
		after := entry.GetAfter()
		if n%2 == 0 && after.GetAsset().GetName() != fmt.Sprint(n) || n%2 == 1 && after.GetAssetValue().GetValueCents() != int64(n) {
			t.Fatalf("entry %d is %v, want change %d", i, after, n)
		}
	}
}
