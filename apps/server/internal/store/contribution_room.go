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

type roomFlows struct{ in, out []*homev1.RoomFlow }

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
				list := flows[to]
				list.in = append(list.in, &homev1.RoomFlow{TransferId: t.ID, On: t.ReceivedOn, AmountCents: cents})
				flows[to] = list
			}
		}
		if from.plan != "" && t.SentCents != nil && t.SentOn <= l.today {
			if cents, ok := cad(*t.SentCents, l.accountByID[*t.FromAccountID].Currency, t.SentOn); ok {
				list := flows[from]
				list.out = append(list.out, &homev1.RoomFlow{TransferId: t.ID, On: t.SentOn, AmountCents: cents})
				flows[from] = list
			}
		}
	}
	for _, list := range flows {
		for _, some := range [][]*homev1.RoomFlow{list.in, list.out} {
			slices.SortStableFunc(some, func(a, b *homev1.RoomFlow) int { return strings.Compare(a.On, b.On) })
		}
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
		contributed := during(flows.in, c.from, endOf(year))
		if plan == "rrsp" {
			contributed = during(flows.in, c.from, today)
		}
		left := c.startCents - sum(contributed)
		lifetime := c.lifetimeCents - sum(contributed)
		withdrawn := during(flows.out, startOf(year), endOf(year))
		switch plan {
		case "tfsa":
			next = nextTFSA(year+1, left, sum(withdrawn))
		case "fhsa":
			next = nextFHSA(year+1, left, lifetime)
		}
		if year == thisYear || plan == "rrsp" {
			person.From, person.StartCents, person.LeftCents, person.Next = c.from, c.startCents, left, next
			person.Contributions = contributed
			person.Withdrawals = during(flows.out, startOf(thisYear), today)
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

func nextTFSA(year int, leftCents, withdrawnCents int64) *homev1.NextRoom {
	limit := tfsaLimitCents(year)
	return &homev1.NextRoom{
		On: startOf(year), AmountCents: leftCents + withdrawnCents + limit, NewLimitCents: limit,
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

func during(flows []*homev1.RoomFlow, from, to string) []*homev1.RoomFlow {
	var some []*homev1.RoomFlow
	for _, flow := range flows {
		if from <= flow.On && flow.On <= to {
			some = append(some, flow)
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
