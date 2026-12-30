import { expect, test } from "vitest";
import { pageAt } from "./pages";

test("an address that ends with a slash is still the same page", () => {
  expect(pageAt("/app")).toBe("overview");
  expect(pageAt("/app/")).toBe("overview");
  expect(pageAt("/app/net-worth")).toBe("netWorth");
  expect(pageAt("/app/net-worth/")).toBe("netWorth");
  expect(pageAt("/app/nowhere")).toBeNull();
});
