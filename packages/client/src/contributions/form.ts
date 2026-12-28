import type { Edit, Plan, Records, RoomEntry } from "../data/model";
import { FHSA_LIFETIME, roomDay } from "../data/plans";
import { parseMoney } from "../lib/money";
import { numberError } from "../lib/typedNumber";
import { uuidv7 } from "../lib/uuid";
import { entriesOf, type Whose } from "./rooms";

// What's typed in the form.
export interface RoomFields extends Whose {
  asOf: string;
  amount: string;
  lifetimeLeft: string;
}
export type RoomProblems = Partial<Record<"asOf" | "amount" | "lifetimeLeft", string>>;

export const blankRoom = (whose: Whose, today: string): RoomFields => ({
  ...whose,
  asOf: roomDay(whose.plan, today),
  amount: "",
  lifetimeLeft: "",
});

export const withPlan = (plan: Plan, today: string): Partial<RoomFields> => ({
  plan,
  asOf: roomDay(plan, today),
});

export function readRoom(
  { plan, userId, asOf, ...typed }: RoomFields,
  today: string,
): { values: Omit<RoomEntry, "id"> } | { problems: RoomProblems } {
  const problems: RoomProblems = {};
  const amount = parseMoney(typed.amount)?.cents;
  const lifetime = plan === "fhsa" ? parseMoney(typed.lifetimeLeft)?.cents : null;
  if (!asOf || asOf > today) problems.asOf = "Pick a date that isn’t in the future.";
  if (amount === undefined) {
    problems.amount = numberError(typed.amount, "Enter the room left, such as 7000.");
  }
  if (lifetime === undefined || (lifetime ?? 0) < 0 || (lifetime ?? 0) > FHSA_LIFETIME) {
    problems.lifetimeLeft = numberError(typed.lifetimeLeft, "Enter what’s left of the $40,000.");
  }
  if (amount === undefined || lifetime === undefined || Object.keys(problems).length) {
    return { problems };
  }
  return { values: { plan, userId, asOf, amount, lifetimeLeft: lifetime } };
}

// Replaces what was entered for that day, if there is anything.
export function roomEdit(values: Omit<RoomEntry, "id">, records: Records): Edit {
  const { amount, lifetimeLeft } = values;
  const saved = entriesOf(values, records).find((e) => e.asOf === values.asOf);
  if (saved) {
    return { op: "update", kind: "roomEntry", id: saved.id, patch: { amount, lifetimeLeft } };
  }
  const id = uuidv7();
  return { op: "create", kind: "roomEntry", id, record: { ...values, id } };
}
