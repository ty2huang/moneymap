import { expect, test } from "vitest";
import type { Records, RoomEntry } from "../data/model";
import type { Room } from "../data/reports";
import { blankRoom, readRoom, roomEdit, withPlan } from "./form";
import { factsOf, overText, type RoomNow, roomsByPlan, toneOf, usedShare } from "./rooms";

const today = "2026-06-15";
const flow = (id: string, date: string, amount: number) => ({ transferId: id, date, amount });
const now = (patch: Partial<RoomNow> = {}): RoomNow => ({
  entryId: "e1",
  from: "2026-01-01",
  start: 1000_00,
  contributions: [],
  withdrawals: [],
  left: 1000_00,
  buffer: 0,
  lifetimeLeft: null,
  next: null,
  dueFromYear: null,
  ...patch,
});
const entry: RoomEntry = {
  id: "e1",
  plan: "tfsa",
  userId: "me",
  asOf: "2026-01-01",
  amount: 1000_00,
  lifetimeLeft: null,
};

test("going over is only taxed past what CRA allows", () => {
  expect(toneOf(now())).toBe("fine");
  expect(overText("tfsa", now())).toBeNull();
  const over = now({ left: -500_00, buffer: 2000_00 });
  expect(toneOf(over)).toBe("warn");
  expect(overText("rrsp", over)).toContain("Within the $2,000.00");
  const far = now({ left: -2500_00, buffer: 2000_00 });
  expect(toneOf(far)).toBe("over");
  expect(overText("rrsp", far)).toContain("$500.00 is past the $2,000.00");
});

test("no room at all is used up", () => {
  expect(usedShare(now({ start: 0 }))).toBe(1);
  expect(usedShare(now({ contributions: [flow("a", "2026-02-01", 250_00)] }))).toBe(0.25);
});

test("explains the room of the next year", () => {
  const next = {
    on: "2027-01-01",
    amount: 7800_00,
    newLimit: 7000_00,
    comesBack: 300_00,
    carriedOver: 0,
    isEstimated: false,
    isCapped: false,
  };
  const facts = factsOf(
    "tfsa",
    now({ left: 500_00, next, withdrawals: [flow("a", "2026-03-01", 400_00)] }),
    entry,
  );
  expect(facts.map(({ label }) => label)).toEqual([
    expect.stringContaining("Room on"),
    "Contributed",
    "Withdrawn",
    "On Jan 1, 2027",
  ]);
  expect(facts[1]).toMatchObject({ text: "None", reasons: [] });
  expect(facts[2]?.reasons).toContainEqual({
    note: "$100.00 took off the excess, so it doesn’t come back.",
  });
  expect(facts[3]?.reasons).toEqual([
    { label: "Left today", text: "$500.00" },
    { label: "2027 limit", text: "+$7,000.00" },
    { label: "Comes back from 2026", text: "+$300.00" },
  ]);
});

test("lists people in the household’s order, and those who left last", () => {
  const room = (plan: Room["plan"], userId: string): Room => ({ plan, userId, now: null });
  const people = [
    room("rrsp", "sam"),
    room("tfsa", "gone"),
    room("tfsa", "sam"),
    room("tfsa", "me"),
  ];
  const plans = roomsByPlan({ people, tfsaLimit: null, leftOut: [] }, [
    { userId: "me" },
    { userId: "sam" },
  ]);
  expect(plans.map(({ plan, list }) => [plan, list.map(({ userId }) => userId)])).toEqual([
    ["tfsa", ["me", "sam", "gone"]],
    ["rrsp", ["sam"]],
  ]);
});

test("an FHSA also needs its lifetime room", () => {
  const blank = blankRoom({ plan: "tfsa", userId: "me" }, today);
  expect(readRoom({ ...blank, amount: "7000" }, today)).toEqual({
    values: { plan: "tfsa", userId: "me", asOf: "2026-01-01", amount: 7000_00, lifetimeLeft: null },
  });
  const fhsa = { ...blank, ...withPlan("fhsa", today), amount: "8000", lifetimeLeft: "50000" };
  expect(readRoom(fhsa, today)).toEqual({ problems: { lifetimeLeft: expect.any(String) } });
});

test("a day has one room", () => {
  const records = { roomEntry: new Map([[entry.id, entry]]) } as unknown as Records;
  const { id: _, ...values } = { ...entry, amount: 5 };
  expect(roomEdit(values, records)).toMatchObject({ op: "update", id: "e1" });
  expect(roomEdit({ ...values, asOf: today }, records)).toMatchObject({ op: "create" });
});
