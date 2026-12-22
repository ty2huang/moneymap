package store

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/ty2huang/moneymap/apps/server/internal/store/db"
	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const householdID = "household"

var (
	currencies = map[string]homev1.Currency{
		"CAD": homev1.Currency_CURRENCY_CAD,
		"USD": homev1.Currency_CURRENCY_USD,
	}
	flows = map[string]homev1.Flow{
		"expense": homev1.Flow_FLOW_EXPENSE,
		"income":  homev1.Flow_FLOW_INCOME,
	}
	accountTypes = map[string]homev1.AccountType{
		"chequing":       homev1.AccountType_ACCOUNT_TYPE_CHEQUING,
		"savings":        homev1.AccountType_ACCOUNT_TYPE_SAVINGS,
		"cash":           homev1.AccountType_ACCOUNT_TYPE_CASH,
		"tfsa":           homev1.AccountType_ACCOUNT_TYPE_TFSA,
		"rrsp":           homev1.AccountType_ACCOUNT_TYPE_RRSP,
		"fhsa":           homev1.AccountType_ACCOUNT_TYPE_FHSA,
		"non_registered": homev1.AccountType_ACCOUNT_TYPE_NON_REGISTERED,
		"credit_card":    homev1.AccountType_ACCOUNT_TYPE_CREDIT_CARD,
		"mortgage":       homev1.AccountType_ACCOUNT_TYPE_MORTGAGE,
		"line_of_credit": homev1.AccountType_ACCOUNT_TYPE_LINE_OF_CREDIT,
		"auto_loan":      homev1.AccountType_ACCOUNT_TYPE_AUTO_LOAN,
		"student_loan":   homev1.AccountType_ACCOUNT_TYPE_STUDENT_LOAN,
		"personal_loan":  homev1.AccountType_ACCOUNT_TYPE_PERSONAL_LOAN,
	}
	categorySorts = map[string]homev1.CategorySort{
		"default": homev1.CategorySort_CATEGORY_SORT_DEFAULT,
		"name":    homev1.CategorySort_CATEGORY_SORT_NAME,
		"custom":  homev1.CategorySort_CATEGORY_SORT_CUSTOM,
	}
	pages = map[string]homev1.Page{
		"transactions":    homev1.Page_PAGE_TRANSACTIONS,
		"transfers":       homev1.Page_PAGE_TRANSFERS,
		"investments":     homev1.Page_PAGE_INVESTMENTS,
		"income_expenses": homev1.Page_PAGE_INCOME_EXPENSES,
		"net_worth":       homev1.Page_PAGE_NET_WORTH,
	}
	operations = map[string]homev1.Operation{
		"create": homev1.Operation_OPERATION_CREATE,
		"update": homev1.Operation_OPERATION_UPDATE,
		"delete": homev1.Operation_OPERATION_DELETE,
	}
)

func nameIn[E comparable](names map[string]E, value E) string {
	for name, v := range names {
		if v == value {
			return name
		}
	}
	return ""
}

func householdRecord(h db.Household) (*homev1.Record, error) {
	var skips []string
	if err := json.Unmarshal([]byte(h.StartSkips), &skips); err != nil {
		return nil, fmt.Errorf("household.start_skips: %w", err)
	}
	settings := &homev1.HouseholdSettings{
		Currency: currencies[h.Currency], TimeZone: h.TimeZone, StartFrom: h.StartFrom,
	}
	for _, skip := range skips {
		settings.StartSkips = append(settings.StartSkips, pages[skip])
	}
	return &homev1.Record{
		Id: householdID, Version: uint64(h.Version), Kind: &homev1.Record_HouseholdSettings{HouseholdSettings: settings},
	}, nil
}

func memberSettingsRecord(m db.MemberSetting) (*homev1.Record, error) {
	settings := &homev1.MemberSettings{}
	if err := json.Unmarshal([]byte(m.ReportHidden), &settings.ReportHiddenCategoryIds); err != nil {
		return nil, fmt.Errorf("member_settings.report_hidden: %w", err)
	}
	if m.CategorySort != nil {
		settings.CategorySort = categorySorts[*m.CategorySort]
	}
	return &homev1.Record{
		Id: m.UserID, Version: uint64(m.Version), Kind: &homev1.Record_MemberSettings{MemberSettings: settings},
	}, nil
}

func accountRecord(a db.Account) *homev1.Record {
	return &homev1.Record{Id: a.ID, Version: uint64(a.Version), Kind: &homev1.Record_Account{Account: &homev1.Account{
		Name:              a.Name,
		Type:              accountTypes[a.Type],
		Currency:          currencies[a.Currency],
		Institution:       a.Institution,
		Last4:             a.Last4,
		OwnerUserId:       a.OwnerUserID,
		StartOn:           a.StartOn,
		StartBalanceCents: a.StartBalanceCents,
		CreditLimitCents:  a.CreditLimitCents,
		InterestRateE3:    int32Of(a.InterestRateE3),
		DisabledOn:        a.DisabledOn,
	}}}
}

func accountRow(id string, a *homev1.Account) db.Account {
	return db.Account{
		ID:                id,
		Name:              strings.TrimSpace(a.GetName()),
		Type:              nameIn(accountTypes, a.GetType()),
		Currency:          nameIn(currencies, a.GetCurrency()),
		Institution:       strings.TrimSpace(a.GetInstitution()),
		Last4:             a.GetLast4(),
		OwnerUserID:       a.OwnerUserId,
		StartOn:           a.GetStartOn(),
		StartBalanceCents: a.GetStartBalanceCents(),
		CreditLimitCents:  a.CreditLimitCents,
		InterestRateE3:    int64Of(a.InterestRateE3),
		DisabledOn:        a.DisabledOn,
	}
}

func categoryRecord(c db.Category) *homev1.Record {
	return &homev1.Record{Id: c.ID, Version: uint64(c.Version), Kind: &homev1.Record_Category{Category: &homev1.Category{
		Type:            flows[c.Type],
		ParentId:        c.ParentID,
		Name:            c.Name,
		Icon:            c.Icon,
		Builtin:         c.Builtin == 1,
		DefaultPosition: int32(c.DefaultPosition),
		CustomPosition:  int32Of(c.CustomPosition),
		Hidden:          c.Hidden == 1,
	}}}
}

func categoryRow(id string, c *homev1.Category) db.Category {
	return db.Category{
		ID:              id,
		Type:            nameIn(flows, c.GetType()),
		ParentID:        c.ParentId,
		Name:            strings.TrimSpace(c.GetName()),
		Icon:            c.GetIcon(),
		Builtin:         flag(c.GetBuiltin()),
		DefaultPosition: int64(c.GetDefaultPosition()),
		CustomPosition:  int64Of(c.CustomPosition),
		Hidden:          flag(c.GetHidden()),
	}
}

func transactionRecord(t db.Transaction) *homev1.Record {
	return &homev1.Record{Id: t.ID, Version: uint64(t.Version), Kind: &homev1.Record_Transaction{Transaction: &homev1.Transaction{
		HappenedOn:        t.HappenedOn,
		Type:              flows[t.Type],
		AccountId:         t.AccountID,
		AmountCents:       t.AmountCents,
		Payee:             t.Payee,
		CategoryId:        t.CategoryID,
		Description:       t.Description,
		ReimbursableCents: t.ReimbursableCents,
	}}}
}

func transactionRow(id string, t *homev1.Transaction) db.Transaction {
	return db.Transaction{
		ID:                id,
		HappenedOn:        t.GetHappenedOn(),
		Type:              nameIn(flows, t.GetType()),
		AccountID:         t.GetAccountId(),
		AmountCents:       t.AmountCents,
		Payee:             t.GetPayee(),
		CategoryID:        t.CategoryId,
		Description:       t.GetDescription(),
		ReimbursableCents: t.GetReimbursableCents(),
	}
}

func reimbursementRecord(r db.Reimbursement) *homev1.Record {
	return &homev1.Record{Id: r.ID, Version: uint64(r.Version), Kind: &homev1.Record_Reimbursement{Reimbursement: &homev1.Reimbursement{
		ExpenseId: r.ExpenseID, DepositId: r.DepositID, AmountCents: r.AmountCents,
	}}}
}

func int32Of(n *int64) *int32 {
	if n == nil {
		return nil
	}
	v := int32(*n)
	return &v
}

func int64Of(n *int32) *int64 {
	if n == nil {
		return nil
	}
	v := int64(*n)
	return &v
}

func flag(on bool) int64 {
	if on {
		return 1
	}
	return 0
}
