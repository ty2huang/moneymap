import { money } from "../lib/money";
import type { Plan } from "./model";

interface PlanInfo {
  label: string;
  name: string;
  // Where to find the room that's typed in.
  source: string;
}

export const PLANS: Record<Plan, PlanInfo> = {
  tfsa: {
    label: "TFSA",
    name: "Tax-free savings account",
    source: "CRA My Account shows your room on January 1 of this year.",
  },
  rrsp: {
    label: "RRSP",
    name: "Registered retirement savings plan",
    source:
      "Use the RRSP deduction limit on your latest notice of assessment, minus any unused contributions it lists.",
  },
  fhsa: {
    label: "FHSA",
    name: "First home savings account",
    source: "It’s $8,000 in the year you open your first one, plus up to $8,000 carried over.",
  },
};
export const PLAN_KEYS = Object.keys(PLANS) as Plan[];

export const FHSA_YEARLY = 8_000_00;
export const FHSA_LIFETIME = 40_000_00;

// Room is always in CAD, whatever the household's currency is.
export const cad = (cents: number) => money(cents, "CAD");
