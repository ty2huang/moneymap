package store

import (
	"slices"
	"strconv"
	"strings"
	"time"

	"google.golang.org/protobuf/proto"

	homev1 "github.com/ty2huang/moneymap/packages/contract/gen/go/moneymap/home/v1"
)

const (
	fhsaYearlyCents      = 8_000_00
	fhsaMostCarriedCents = 8_000_00
	fhsaLifetimeCents    = 40_000_00
	rrspBufferCents      = 2_000_00

	// Notices of assessment have come by then for everyone who filed on time.
	noticeMonth = time.June
)

// tfsaLimits are in dollars, by the first year they applied. Add the next year's when the CRA announces it, usually in
// November: https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account/contributing/calculate-room.html
var tfsaLimits = []struct {
	from    int
	dollars int64
}{
	{2009, 5000}, {2013, 5500}, {2015, 10000}, {2016, 5500}, {2019, 6000}, {2023, 6500}, {2024, 7000}, {2027, 7500},
}

const lastKnownTFSAYear = 2027

func tfsaLimitCents(year int) int64 {
	var dollars int64
	for _, limit := range tfsaLimits {
		if limit.from <= year {
			dollars = limit.dollars
		}
	}
	return dollars * 100
}

type planOf struct{ plan, userID string }

func (l *ledger) planOf(accountID *string) planOf {
	if accountID == nil {
		return planOf{}
	}
	account := l.accountByID[*accountID]
	if plans[account.Type] == homev1.Plan_PLAN_UNSPECIFIED || account.OwnerUserID == nil {
		return planOf{}
	}
	return planOf{account.Type, *account.OwnerUserID}
}

type roomFlow struct {
	*homev1.RoomFlow
	isWithdrawal bool
}

// Oldest first. Within a day, by when they were sent, and then in the order they were added, since transfers have no time.
type roomFlows []roomFlow

// Transfers between two accounts of one person's plan don't count, and neither do those from someone's FHSA to their RRSP.
func (l *ledger) roomFlows(leftOut map[string]bool) map[planOf]roomFlows {
	flows := map[planOf]roomFlows{}
	cad := func(cents int64, currency, on string) (int64, bool) {
		converted, ok := l.rates.convert(cents, currency, "CAD", on)
		if !ok {
			leftOut[currency] = true
		}
		return converted, ok
	}
	for _, t := range l.transfers {
		from, to := l.planOf(t.FromAccountID), l.planOf(t.ToAccountID)
		if from == to {
			continue
		}
		if to.plan != "" && t.ReceivedOn <= l.today && !isFHSAToRRSP(from, to) {
			received, ok := l.received(t)
			if !ok && t.SentCents != nil {
				leftOut[l.unrated(t)] = true
			}
			if !ok {
				continue
			}
			if cents, ok := cad(received, l.accountByID[*t.ToAccountID].Currency, t.ReceivedOn); ok {
				flow := &homev1.RoomFlow{TransferId: t.ID, On: t.ReceivedOn, AmountCents: cents}
				flows[to] = append(flows[to], roomFlow{flow, false})
			}
		}
		if from.plan != "" && t.SentCents != nil && t.SentOn <= l.today {
			if cents, ok := cad(*t.SentCents, l.accountByID[*t.FromAccountID].Currency, t.SentOn); ok {
				flow := &homev1.RoomFlow{TransferId: t.ID, On: t.SentOn, AmountCents: cents}
				flows[from] = append(flows[from], roomFlow{flow, true})
			}
		}
	}
	for _, list := range flows {
		slices.SortStableFunc(list, func(a, b roomFlow) int { return strings.Compare(a.On, b.On) })
	}
	return flows
}

func isFHSAToRRSP(from, to planOf) bool {
	return from.plan == "fhsa" && to.plan == "rrsp" && from.userID == to.userID
}

func (l *ledger) contributionRoom() *homev1.GetContributionRoomResponse {
	leftOut := map[string]bool{}
	flows := l.roomFlows(leftOut)
	people := map[planOf]*homev1.ContributionRoom{}
	add := func(of planOf) *homev1.ContributionRoom {
		if people[of] == nil {
			people[of] = &homev1.ContributionRoom{Plan: plans[of.plan], UserId: of.userID}
		}
		return people[of]
	}
	for _, account := range l.accounts {
		if of := l.planOf(&account.ID); of.plan != "" && account.DisabledOn == nil {
			add(of)
		}
	}
	latest := map[planOf]roomCount{}
	for _, entry := range l.roomEntries {
		if entry.AsOf > l.today {
			continue
		}
		of := planOf{entry.Plan, entry.UserID}
		add(of).RoomEntryId = proto.String(entry.ID)
		count := roomCount{from: entry.AsOf, startCents: entry.AmountCents}
		if entry.LifetimeLeftCents != nil {
			count.lifetimeCents = *entry.LifetimeLeftCents
		}
		latest[of] = count
	}
	answer := &homev1.GetContributionRoomResponse{LeftOut: currenciesNamed(sortedKeys(leftOut))}
	if year := dateOf(l.today).Year(); year <= lastKnownTFSAYear {
		answer.TfsaLimit = &homev1.TFSALimit{Year: int32(year), AmountCents: tfsaLimitCents(year)}
	}
	for of, person := range people {
		answer.People = append(answer.People, person)
		if count, ok := latest[of]; ok {
			count.fill(person, of.plan, flows[of], l.today)
		}
	}
	slices.SortFunc(answer.People, func(a, b *homev1.ContributionRoom) int {
		if a.UserId != b.UserId {
			return strings.Compare(a.UserId, b.UserId)
		}
		return int(a.Plan - b.Plan)
	})
	return answer
}

// roomCount is the room at the start of a day, and what's left of the FHSA's lifetime limit then.
type roomCount struct {
	from          string
	startCents    int64
	lifetimeCents int64
}

func (c roomCount) fill(person *homev1.ContributionRoom, plan string, flows roomFlows, today string) {
	thisYear := dateOf(today).Year()
	var next *homev1.NextRoom
	enteredIn := dateOf(c.from).Year()
	for year := enteredIn; ; year++ {
		until := endOf(year)
		if plan == "rrsp" {
			until = today
		}
		counted := flows.during(c.from, until)
		contributed := counted.contributions()
		left := c.startCents - sum(contributed)
		lifetime := c.lifetimeCents - sum(contributed)
		switch plan {
		case "tfsa":
			var comesBack int64
			left, comesBack = afterTFSA(c.startCents, counted)
			// The room that was entered can't say if a withdrawal before it took off an excess, so all of it comes back.
			allYear := flows.during(startOf(year), endOf(year))
			earlier := sum(allYear.withdrawals()) - sum(counted.withdrawals())
			next = nextTFSA(year+1, left, comesBack+earlier)
		case "fhsa":
			next = nextFHSA(year+1, left, lifetime)
		}
		if year == thisYear || plan == "rrsp" {
			person.From, person.StartCents, person.LeftCents, person.Next = c.from, c.startCents, left, next
			person.Contributions = contributed
			person.Withdrawals = flows.during(startOf(thisYear), today).withdrawals()
			if plan == "fhsa" {
				person.LifetimeLeftCents = &lifetime
			}
			break
		}
		c = roomCount{from: next.On, startCents: next.AmountCents, lifetimeCents: lifetime}
	}
	if plan != "rrsp" {
		return
	}
	person.BufferCents = rrspBufferCents
	taxYear := thisYear - 1
	if dateOf(today).Month() < noticeMonth {
		taxYear--
	}
	if enteredIn <= taxYear {
		person.DueFromYear = proto.Int32(int32(taxYear))
	}
}

// afterTFSA is the room left, and how much of what was withdrawn comes back on January 1. A withdrawal first takes off
// the excess there is that day, and only the rest comes back:
// https://www.canada.ca/en/revenue-agency/services/tax/individuals/topics/tax-free-savings-account/tax-payable-on-tfsas/examples-qualifying-portion-a-withdrawal.html
func afterTFSA(startCents int64, flows roomFlows) (leftCents, comesBackCents int64) {
	leftCents = startCents
	for _, flow := range flows {
		if !flow.isWithdrawal {
			leftCents -= flow.AmountCents
			continue
		}
		excess := min(max(0, -leftCents), flow.AmountCents)
		leftCents += excess
		comesBackCents += flow.AmountCents - excess
	}
	return leftCents, comesBackCents
}

func nextTFSA(year int, leftCents, comesBackCents int64) *homev1.NextRoom {
	limit := tfsaLimitCents(year)
	return &homev1.NextRoom{
		On: startOf(year), AmountCents: leftCents + comesBackCents + limit, NewLimitCents: limit,
		IsLimitEstimated: year > lastKnownTFSAYear,
	}
}

func nextFHSA(year int, leftCents, lifetimeCents int64) *homev1.NextRoom {
	carried := min(leftCents, fhsaMostCarriedCents)
	return &homev1.NextRoom{
		On: startOf(year), AmountCents: min(fhsaYearlyCents+carried, lifetimeCents), NewLimitCents: fhsaYearlyCents,
		CarriedOverCents: carried, CappedByLifetime: fhsaYearlyCents+carried > lifetimeCents,
	}
}

func (f roomFlows) during(from, to string) roomFlows {
	var some roomFlows
	for _, flow := range f {
		if from <= flow.On && flow.On <= to {
			some = append(some, flow)
		}
	}
	return some
}

func (f roomFlows) contributions() []*homev1.RoomFlow { return f.only(false) }
func (f roomFlows) withdrawals() []*homev1.RoomFlow   { return f.only(true) }

func (f roomFlows) only(withdrawals bool) []*homev1.RoomFlow {
	var some []*homev1.RoomFlow
	for _, flow := range f {
		if flow.isWithdrawal == withdrawals {
			some = append(some, flow.RoomFlow)
		}
	}
	return some
}

func sum(flows []*homev1.RoomFlow) int64 {
	var cents int64
	for _, flow := range flows {
		cents += flow.AmountCents
	}
	return cents
}

func startOf(year int) string { return strconv.Itoa(year) + "-01-01" }
func endOf(year int) string   { return strconv.Itoa(year) + "-12-31" }
