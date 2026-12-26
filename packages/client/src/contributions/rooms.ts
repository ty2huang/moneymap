import type { Account, Plan, Records, RoomEntry } from "../data/model";
import { cad, PLAN_KEYS } from "../data/plans";
import type { Room, RoomFlow, Rooms } from "../data/reports";
import { dateParts, fmtDate, todayISO } from "../lib/dates";

export type RoomNow = NonNullable<Room["now"]>;
export type Whose = Pick<Room, "plan" | "userId">;

export const roomKey = ({ plan, userId }: Whose) => `${plan} ${userId}`;

const MOST_FLOWS = 8;

const sum = (flows: readonly RoomFlow[]) => flows.reduce((total, { amount }) => total + amount, 0);
const yearOf = (date: string) => dateParts(date)[0];
// The year only shows if it isn't this one.
const dayText = (date: string) =>
  yearOf(date) === yearOf(todayISO())
    ? fmtDate(date, { month: "short", day: "numeric" })
    : fmtDate(date);

// Each plan that someone has, with its people in the same order as everywhere else. Those who left come last.
export function roomsByPlan(
  rooms: Rooms,
  people: readonly { userId: string }[],
): { plan: Plan; list: Room[] }[] {
  const placeOf = ({ userId }: Room) => {
    const at = people.findIndex((p) => p.userId === userId);
    return at < 0 ? people.length : at;
  };
  return PLAN_KEYS.map((plan) => ({
    plan,
    list: rooms.people.filter((room) => room.plan === plan).sort((a, b) => placeOf(a) - placeOf(b)),
  })).filter(({ list }) => list.length);
}

// The banks where the person has one.
export const placesOf = ({ plan, userId }: Whose, accounts: Iterable<Account>): string[] => [
  ...new Set(
    [...accounts]
      .filter((a) => a.type === plan && a.ownerId === userId && !a.disabledOn)
      .map((a) => a.institution || a.name),
  ),
];

export const contributed = (now: RoomNow) => sum(now.contributions);

// From 0 to 1.
export const usedShare = (now: RoomNow) =>
  now.start > 0 ? Math.min(1, contributed(now) / now.start) : 1;

// An RRSP can go over by a bit before it's taxed.
export function toneOf({ left, buffer }: RoomNow): "fine" | "warn" | "over" {
  if (left >= 0) return "fine";
  return -left <= buffer ? "warn" : "over";
}

// What comes of going over. Null for someone who hasn't.
export function overText(plan: Plan, { left, buffer }: RoomNow): string | null {
  if (left >= 0) return null;
  const over = -left;
  if (plan === "fhsa") {
    return "CRA taxes the excess 1% a month, until it’s withdrawn or next year’s room covers it.";
  }
  if (!buffer) return "CRA taxes the excess 1% a month until it’s withdrawn.";
  return over <= buffer
    ? `Within the ${cad(buffer)} CRA allows. Past that, the excess is taxed 1% a month.`
    : `${cad(over - buffer)} is past the ${cad(buffer)} CRA allows, and taxed 1% a month.`;
}

// A line of what explains an amount.
export type Reason = { title: string } | { note: string } | { label: string; text: string };

export interface RoomFact {
  label: string;
  text: string;
  isDue?: boolean;
  reasons: Reason[];
}

export function factsOf(
  plan: Plan,
  now: RoomNow,
  // What was typed in, which the rest is worked out from.
  entry: RoomEntry | undefined,
): RoomFact[] {
  const { next, lifetimeLeft } = now;
  const withdrawn = sum(now.withdrawals);
  const isCarried = entry && entry.asOf !== now.from;
  const facts: RoomFact[] = [
    {
      label: `Room on ${dayText(now.from)}`,
      text: cad(now.start),
      reasons: isCarried
        ? [
            {
              note: `Carried forward from the ${cad(entry.amount)} entered for ${dayText(entry.asOf)}: each January’s limit and the year before’s withdrawals added, and contributions taken off.`,
            },
          ]
        : [],
    },
    flowsFact("Contributed", "Contributions", now.contributions, []),
  ];
  if (plan === "tfsa") {
    const lost = next && withdrawn > next.comesBack ? withdrawn - next.comesBack : 0;
    const notes = [
      lost > 0 && `${cad(lost)} took off the excess, so it doesn’t come back.`,
      next && next.comesBack > 0 && `${cad(next.comesBack)} comes back on ${fmtDate(next.on)}.`,
    ].flatMap((note) => (note ? { note } : []));
    facts.push(flowsFact("Withdrawn", "Withdrawals", now.withdrawals, notes));
  }
  if (lifetimeLeft !== null) {
    facts.push({ label: "Lifetime left", text: cad(lifetimeLeft), reasons: [] });
  }
  if (next) {
    facts.push({
      label: `On ${fmtDate(next.on)}`,
      text: cad(next.amount),
      reasons: nextReasons(plan, now, next),
    });
  }
  if (plan === "rrsp" && entry) facts.push(noticeFact(now, yearOf(entry.asOf)));
  return facts;
}

function flowsFact(
  label: string,
  title: string,
  flows: readonly RoomFlow[],
  notes: Reason[],
): RoomFact {
  const total = sum(flows);
  if (!total) return { label, text: "None", reasons: [] };
  const newest = [...flows].sort((a, b) => (a.date < b.date ? 1 : -1));
  const others = newest.length - MOST_FLOWS;
  return {
    label,
    text: cad(total),
    reasons: [
      ...notes,
      { title },
      ...newest
        .slice(0, MOST_FLOWS)
        .map(({ date, amount }) => ({ label: dayText(date), text: cad(amount) })),
      ...(others > 0 ? [{ note: `and ${others} more` }] : []),
    ],
  };
}

// About the next notice of assessment.
const noticeFact = ({ dueFromYear }: RoomNow, year: number): RoomFact =>
  dueFromYear === null
    ? {
        label: "Next update",
        text: `Spring ${year + 1}`,
        reasons: [
          {
            note: `From the ${year} notice of assessment, which CRA sends once the return is filed.`,
          },
        ],
      }
    : {
        label: "Next update",
        text: "Due now",
        isDue: true,
        reasons: [{ note: `The ${dueFromYear} notice of assessment has the new room.` }],
      };

function nextReasons(plan: Plan, now: RoomNow, next: NonNullable<RoomNow["next"]>): Reason[] {
  const year = yearOf(next.on);
  const isTfsa = plan === "tfsa";
  const reasons: Reason[] = [];
  if (now.left < 0) reasons.push({ label: "Over today", text: cad(now.left) });
  else if (isTfsa) reasons.push({ label: "Left today", text: cad(now.left) });
  else reasons.push({ label: "Carried over", text: cad(next.carriedOver) });
  reasons.push({ label: `${year} limit`, text: `+${cad(next.newLimit)}` });
  if (next.comesBack > 0) {
    reasons.push({ label: `Comes back from ${year - 1}`, text: `+${cad(next.comesBack)}` });
  }
  if (next.isEstimated) {
    reasons.push({
      note: `The ${year} limit isn’t set yet, so this uses the ${year - 1} one.`,
    });
  }
  if (next.isCapped) reasons.push({ note: "Cut to what’s left of the lifetime limit." });
  if (!isTfsa && now.left > next.carriedOver) {
    reasons.push({ note: `Only ${cad(next.newLimit)} of what’s left carries over.` });
  }
  return reasons;
}

export const entriesOf = ({ plan, userId }: Whose, { roomEntry }: Records): RoomEntry[] =>
  [...roomEntry.values()].filter((e) => e.plan === plan && e.userId === userId);

export const entryText = ({ amount, lifetimeLeft }: RoomEntry) =>
  lifetimeLeft === null ? cad(amount) : `${cad(amount)}, ${cad(lifetimeLeft)} lifetime`;
