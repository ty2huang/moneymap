import { expect, test } from "vitest";
import type { ActivityItem } from "../data/reports";
import { activityText, agoText } from "./activity";

const item = (patch: Partial<ActivityItem>): ActivityItem => ({
  userId: "u",
  at: new Date(0),
  action: "added",
  recordType: "transaction",
  count: 1,
  name: "",
  detail: "",
  ...patch,
});

test("says what someone did", () => {
  expect(activityText(item({}))).toBe("added a transaction");
  expect(activityText(item({ count: 3, action: "edited" }))).toBe("changed 3 transactions");
  expect(activityText(item({ recordType: "asset", name: "Car" }))).toBe("added Car");
  expect(activityText(item({ action: "renamed", name: "Food", detail: "Meals" }))).toBe(
    "renamed Meals to Food",
  );
  expect(activityText(item({ action: "start_date_set" }))).toBe(
    "set pages to start with “All dates”",
  );
  // From a newer server.
  expect(activityText(item({ action: "frozen", recordType: "thing" }))).toBe("changed something");
});

test("says how long ago", () => {
  const now = new Date("2026-12-23T12:00:00Z");
  const ago = (minutes: number) => agoText(new Date(now.getTime() - minutes * 60_000), now);
  expect([0, 5, 60, 180, 1440, 4320].map(ago)).toEqual([
    "Just now",
    "5 min ago",
    "1 hour ago",
    "3 hours ago",
    "1 day ago",
    "3 days ago",
  ]);
});
