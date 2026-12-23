import { expect, test } from "vitest";
import type { ActivityItem } from "../data/reports";
import { activityText } from "./activity";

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
  expect(activityText(item({ action: "start_date_set" }))).toBe("set the start date to all dates");
  // From a newer server.
  expect(activityText(item({ action: "frozen", recordType: "thing" }))).toBe("changed something");
});
