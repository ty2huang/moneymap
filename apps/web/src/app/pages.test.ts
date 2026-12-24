import { expect, test } from "vitest";
import { pageAt } from "./pages";

test("an address that ends with a slash is still the same page", () => {
  expect(pageAt("/")).toBe("overview");
  expect(pageAt("/net-worth")).toBe("netWorth");
  expect(pageAt("/net-worth/")).toBe("netWorth");
  expect(pageAt("/nowhere")).toBeNull();
});
