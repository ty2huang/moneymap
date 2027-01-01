package store

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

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
	categorySuggestions = map[string]homev1.CategorySuggestion{
		"most_recent": homev1.CategorySuggestion_CATEGORY_SUGGESTION_MOST_RECENT,
		"most_common": homev1.CategorySuggestion_CATEGORY_SUGGESTION_MOST_COMMON,
	}
	setupSteps = map[string]homev1.SetupStep{
		"categories":   homev1.SetupStep_SETUP_STEP_CATEGORIES,
		"accounts":     homev1.SetupStep_SETUP_STEP_ACCOUNTS,
		"transactions": homev1.SetupStep_SETUP_STEP_TRANSACTIONS,
		"transfers":    homev1.SetupStep_SETUP_STEP_TRANSFERS,
		"investments":  homev1.SetupStep_SETUP_STEP_INVESTMENTS,
		"invite":       homev1.SetupStep_SETUP_STEP_INVITE,
	}
	pages = map[string]homev1.Page{
		"transactions":    homev1.Page_PAGE_TRANSACTIONS,
		"transfers":       homev1.Page_PAGE_TRANSFERS,
		"investments":     homev1.Page_PAGE_INVESTMENTS,
		"income_expenses": homev1.Page_PAGE_INCOME_EXPENSES,
		"net_worth":       homev1.Page_PAGE_NET_WORTH,
	}
	sides = map[string]homev1.Side{
		"buy":  homev1.Side_SIDE_BUY,
		"sell": homev1.Side_SIDE_SELL,
	}
	assetTypes = map[string]homev1.AssetType{
		"real_estate": homev1.AssetType_ASSET_TYPE_REAL_ESTATE,
		"vehicle":     homev1.AssetType_ASSET_TYPE_VEHICLE,
		"valuables":   homev1.AssetType_ASSET_TYPE_VALUABLES,
		"business":    homev1.AssetType_ASSET_TYPE_BUSINESS,
		"other":       homev1.AssetType_ASSET_TYPE_OTHER,
	}
	valuationMethods = map[string]homev1.ValuationMethod{
		"estimate":            homev1.ValuationMethod_VALUATION_METHOD_ESTIMATE,
		"appraisal":           homev1.ValuationMethod_VALUATION_METHOD_APPRAISAL,
		"property_assessment": homev1.ValuationMethod_VALUATION_METHOD_PROPERTY_ASSESSMENT,
		"market_comparison":   homev1.ValuationMethod_VALUATION_METHOD_MARKET_COMPARISON,
		"purchase_price":      homev1.ValuationMethod_VALUATION_METHOD_PURCHASE_PRICE,
	}
	plans = map[string]homev1.Plan{
		"tfsa": homev1.Plan_PLAN_TFSA,
		"rrsp": homev1.Plan_PLAN_RRSP,
		"fhsa": homev1.Plan_PLAN_FHSA,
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

// nameList is JSON, sorted and without repeats, or empty if one of the values has no name.
func nameList[E comparable](names map[string]E, values []E) string {
	list := []string{}
	for _, value := range values {
		name := nameIn(names, value)
		if name == "" {
			return ""
		}
		list = append(list, name)
	}
	slices.Sort(list)
	text, _ := json.Marshal(slices.Compact(list))
	return string(text)
}

func valuesOf[E any](names map[string]E, list string) (values []E, err error) {
	var found []string
	if err := json.Unmarshal([]byte(list), &found); err != nil {
		return nil, err
	}
	for _, name := range found {
		values = append(values, names[name])
	}
	return values, nil
}

func householdRecord(h db.Household) (*homev1.Record, error) {
	skips, err := valuesOf(pages, h.StartSkips)
	if err != nil {
		return nil, fmt.Errorf("household.start_skips: %w", err)
	}
	settings := &homev1.HouseholdSettings{
		Currency: currencies[h.Currency], TimeZone: h.TimeZone, StartFrom: h.StartFrom, StartSkips: skips,
		CategorySuggestion: categorySuggestions[h.CategorySuggestion],
	}
	return &homev1.Record{
		Id: householdID, Version: uint64(h.Version), Kind: &homev1.Record_HouseholdSettings{HouseholdSettings: settings},
	}, nil
}

func memberSettingsRecord(m db.MemberSetting) (*homev1.Record, error) {
	steps, err := valuesOf(setupSteps, m.SetupStepsDone)
	if err != nil {
		return nil, fmt.Errorf("member_settings.setup_steps_done: %w", err)
	}
	settings := &homev1.MemberSettings{SetupStepsDone: steps}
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

func transferRecord(t db.Transfer) *homev1.Record {
	return &homev1.Record{Id: t.ID, Version: uint64(t.Version), Kind: &homev1.Record_Transfer{Transfer: &homev1.Transfer{
		SentOn:        t.SentOn,
		ReceivedOn:    t.ReceivedOn,
		FromAccountId: t.FromAccountID,
		ToAccountId:   t.ToAccountID,
		SentCents:     t.SentCents,
		ReceivedCents: t.ReceivedCents,
		Description:   t.Description,
	}}}
}

func transferRow(id string, t *homev1.Transfer) db.Transfer {
	return db.Transfer{
		ID:            id,
		SentOn:        t.GetSentOn(),
		ReceivedOn:    t.GetReceivedOn(),
		FromAccountID: t.FromAccountId,
		ToAccountID:   t.ToAccountId,
		SentCents:     t.SentCents,
		ReceivedCents: t.ReceivedCents,
		Description:   t.GetDescription(),
	}
}

func tradeRecord(t db.Trade) *homev1.Record {
	return &homev1.Record{Id: t.ID, Version: uint64(t.Version), Kind: &homev1.Record_Trade{Trade: &homev1.Trade{
		TradedOn:    t.TradedOn,
		Side:        sides[t.Side],
		AccountId:   t.AccountID,
		Symbol:      t.Symbol,
		Exchange:    t.Exchange,
		SharesE8:    t.SharesE8,
		PriceE8:     t.PriceE8,
		FeeCents:    t.FeeCents,
		Description: t.Description,
	}}}
}

func tradeRow(id string, t *homev1.Trade) db.Trade {
	return db.Trade{
		ID:          id,
		TradedOn:    t.GetTradedOn(),
		Side:        nameIn(sides, t.GetSide()),
		AccountID:   t.GetAccountId(),
		Symbol:      capitals(t.GetSymbol()),
		Exchange:    capitals(t.GetExchange()),
		SharesE8:    t.SharesE8,
		PriceE8:     t.PriceE8,
		FeeCents:    t.GetFeeCents(),
		Description: t.GetDescription(),
	}
}

func sharePriceRecord(p db.SharePrice) *homev1.Record {
	return &homev1.Record{Id: p.ID, Version: uint64(p.Version), Kind: &homev1.Record_SharePrice{SharePrice: &homev1.SharePrice{
		Symbol: p.Symbol, Exchange: p.Exchange, Currency: currencies[p.Currency], PricedOn: p.PricedOn, PriceE8: p.PriceE8,
	}}}
}

func sharePriceRow(id string, p *homev1.SharePrice) db.SharePrice {
	return db.SharePrice{
		ID: id, Symbol: capitals(p.GetSymbol()), Exchange: capitals(p.GetExchange()),
		Currency: nameIn(currencies, p.GetCurrency()), PricedOn: p.GetPricedOn(), PriceE8: p.GetPriceE8(),
	}
}

func assetRecord(a db.Asset) *homev1.Record {
	return &homev1.Record{Id: a.ID, Version: uint64(a.Version), Kind: &homev1.Record_Asset{Asset: &homev1.Asset{
		Name:               a.Name,
		Type:               assetTypes[a.Type],
		OwnerUserId:        a.OwnerUserID,
		PurchasedOn:        a.PurchasedOn,
		PurchasePriceCents: a.PurchasePriceCents,
		LinkedAccountId:    a.LinkedAccountID,
		SoldOn:             a.SoldOn,
		SoldPriceCents:     a.SoldPriceCents,
		Notes:              a.Notes,
	}}}
}

func assetRow(id string, a *homev1.Asset) db.Asset {
	return db.Asset{
		ID:                 id,
		Name:               strings.TrimSpace(a.GetName()),
		Type:               nameIn(assetTypes, a.GetType()),
		OwnerUserID:        a.OwnerUserId,
		PurchasedOn:        a.PurchasedOn,
		PurchasePriceCents: a.PurchasePriceCents,
		LinkedAccountID:    a.LinkedAccountId,
		SoldOn:             a.SoldOn,
		SoldPriceCents:     a.SoldPriceCents,
		Notes:              a.GetNotes(),
	}
}

func assetValueRecord(v db.AssetValue) *homev1.Record {
	return &homev1.Record{Id: v.ID, Version: uint64(v.Version), Kind: &homev1.Record_AssetValue{AssetValue: &homev1.AssetValue{
		AssetId: v.AssetID, ValuedOn: v.ValuedOn, ValueCents: v.ValueCents, Method: valuationMethods[v.Method],
	}}}
}

func assetValueRow(id string, v *homev1.AssetValue) db.AssetValue {
	return db.AssetValue{
		ID: id, AssetID: v.GetAssetId(), ValuedOn: v.GetValuedOn(), ValueCents: v.GetValueCents(),
		Method: nameIn(valuationMethods, v.GetMethod()),
	}
}

func roomEntryRecord(r db.RoomEntry) (*homev1.Record, error) {
	enteredAt, err := time.Parse(time.RFC3339Nano, r.EnteredAt)
	if err != nil {
		return nil, fmt.Errorf("room_entries.entered_at: %w", err)
	}
	return &homev1.Record{Id: r.ID, Version: uint64(r.Version), Kind: &homev1.Record_RoomEntry{RoomEntry: &homev1.RoomEntry{
		Plan: plans[r.Plan], UserId: r.UserID, AsOf: r.AsOf, AmountCents: r.AmountCents, LifetimeLeftCents: r.LifetimeLeftCents,
		EnteredByUserId: r.EnteredByUserID, EnteredAt: timestamppb.New(enteredAt),
	}}}, nil
}

func roomEntryRow(id string, r *homev1.RoomEntry) db.RoomEntry {
	return db.RoomEntry{
		ID: id, Plan: nameIn(plans, r.GetPlan()), UserID: r.GetUserId(), AsOf: r.GetAsOf(), AmountCents: r.GetAmountCents(),
		LifetimeLeftCents: r.LifetimeLeftCents,
	}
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
