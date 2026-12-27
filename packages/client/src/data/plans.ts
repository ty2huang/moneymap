import { dateOn, dateParts } from "../lib/dates";
import { money } from "../lib/money";
import type { Account, Plan } from "./model";

interface PlanInfo {
  label: string;
  // How new room comes.
  about: string;
  // Where to find the room that's typed in.
  source: string;
  help: { title: string; text: string }[];
}

export const PLANS: Record<Plan, PlanInfo> = {
  tfsa: {
    label: "TFSA",
    about:
      "Each January 1 adds the new year’s limit, and gives back what was withdrawn the year before.",
    source:
      "CRA My Account shows the room as of January 1. Transfers from the date on are taken off.",
    help: [
      {
        title: "What counts",
        text: "Transfers into a person’s TFSAs are contributions, and transfers out are withdrawals. Moves between their own TFSAs, growth, dividends and trades don’t count.",
      },
      {
        title: "Going over",
        text: "CRA taxes the excess 1% a month until it’s withdrawn. A withdrawal takes off the excess first, and only the rest comes back in January.",
      },
    ],
  },
  rrsp: {
    label: "RRSP",
    about:
      "New room comes once a year, on the notice of assessment. Withdrawals don’t give any back.",
    source:
      "The deduction limit on the latest notice of assessment, less any unused contributions it lists. It counts from early March, once contributions stop counting toward the year before.",
    help: [
      {
        title: "What counts",
        text: "Transfers into a person’s RRSPs are contributions, except from their own FHSA. Moves between their own RRSPs, growth, dividends and trades don’t count.",
      },
      {
        title: "The first 60 days",
        text: "Contributions made by early March can count toward the year before. Room from a notice of assessment counts from the day after.",
      },
      {
        title: "Going over",
        text: "CRA allows $2,000 over. Past that, the excess is taxed 1% a month.",
      },
    ],
  },
  fhsa: {
    label: "FHSA",
    about:
      "$8,000 a year, up to $40,000 in all. Each January 1 adds $8,000, plus up to $8,000 left unused the year before.",
    source:
      "CRA My Account shows the room as of January 1. Transfers from the date on are taken off. Lifetime room is what’s left of the $40,000.",
    help: [
      {
        title: "What counts",
        text: "Transfers into a person’s FHSAs are contributions, from their RRSP too. Moves between their own FHSAs, growth, dividends and trades don’t count.",
      },
      {
        title: "Withdrawals",
        text: "Don’t give any room back, whether they’re for a home or not.",
      },
      {
        title: "Going over",
        text: "CRA taxes the excess 1% a month, until it’s withdrawn or the next year’s room covers it.",
      },
    ],
  },
};
export const PLAN_KEYS = Object.keys(PLANS) as Plan[];

// Null for an account that isn't registered. A registered one belongs to one person.
export const planOf = ({ type }: Pick<Account, "type">): Plan | null =>
  PLAN_KEYS.find((plan) => plan === type) ?? null;

export const FHSA_YEARLY = 8_000_00;
export const FHSA_LIFETIME = 40_000_00;

const RRSP_DAYS_FOR_LAST_YEAR = 60;
// Notices of assessment have come by then for everyone who filed on time. The server expects them then too.
const NOTICE_MONTH = 6;

// The day that the latest room someone can look up counts from.
export function roomDay(plan: Plan, today: string): string {
  const [year, month] = dateParts(today);
  if (plan !== "rrsp") return dateOn(year, 1, 1);
  return dateOn(month < NOTICE_MONTH ? year - 1 : year, 1, RRSP_DAYS_FOR_LAST_YEAR + 1);
}

// Room is always in CAD, whatever the household's currency is. Cents only show if there are some.
export const cad = (cents: number) => money(cents, "CAD", { whole: cents % 100 === 0 });
