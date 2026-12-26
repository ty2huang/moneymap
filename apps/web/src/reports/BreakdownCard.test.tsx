import type { HouseholdClient } from "@moneymap/client/data/client";
import type { PivotRow } from "@moneymap/client/reports/pivot";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HouseholdContext } from "../app/household";
import { BreakdownCard } from "./BreakdownCard";

beforeEach(() => {
  // What jsdom doesn't have.
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(800);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const row = (id: string, amounts: Record<string, number>, rows: PivotRow[] = []): PivotRow => ({
  id,
  label: id,
  level: rows.length ? "section" : "category",
  cells: new Map(Object.entries(amounts)),
  rows,
  drill: { page: "/transactions", filters: {} },
});
const expenses = row("expense", {}, [
  row("Rent", { "2025-12": 1000_00, "2026-01": 1000_00 }),
  row("Food", { "2025-12": 400_00, "2026-01": 300_00 }),
  row("Trips", { "2026-01": -200_00 }),
]);

function renderCard(months: string[], section = expenses) {
  const onOpen = vi.fn();
  const client = {} as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  render(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <BreakdownCard
        sections={[section]}
        pivot={{ sections: [section], net: row("net", {}) }}
        months={months}
        home="CAD"
        onOpen={onOpen}
      />
    </HouseholdContext>,
  );
  return onOpen;
}
const opened = (onOpen: ReturnType<typeof renderCard>) =>
  onOpen.mock.lastCall?.map(({ id }: { id: string }) => id);

test("opens the transactions of a segment, by month and by year", () => {
  const onOpen = renderCard(["2025-12", "2026-01"]);
  fireEvent.click(screen.getByRole("button", { name: "Food, Jan 2026, $300" }));
  expect(opened(onOpen)).toEqual(["Food", "2026-01"]);

  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  fireEvent.click(screen.getByRole("button", { name: "Trips, 2026, −$200" }));
  expect(opened(onOpen)).toEqual(["Trips", "2026"]);
});

test("is one stop for the keyboard, with arrow keys between the segments", () => {
  renderCard(["2025-12", "2026-01"]);
  const segments = screen.getAllByRole("button", { name: /20\d\d/ });
  const stops = segments.filter((segment) => segment.tabIndex === 0);
  expect(stops.map((stop) => stop.getAttribute("aria-label"))).toEqual(["Rent, Jan 2026, $1,000"]);

  const focused = () => document.activeElement?.getAttribute("aria-label");
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
  screen.getByRole("button", { name: "Food, Dec 2025, $400" }).focus();
  press("ArrowDown");
  expect(focused()).toBe("Rent, Dec 2025, $1,000");
  press("ArrowRight");
  expect(focused()).toBe("Rent, Jan 2026, $1,000");
  // It's below zero, although it's also the smallest.
  press("ArrowDown");
  expect(focused()).toBe("Trips, Jan 2026, −$200");
  press("ArrowUp");
  press("ArrowUp");
  expect(focused()).toBe("Food, Jan 2026, $300");
});

test("still opens what comes to zero", () => {
  const months = { "2025-11": 100_00, "2025-12": -100_00, "2026-01": 100_00, "2026-02": -100_00 };
  const onOpen = renderCard(Object.keys(months), row("expense", {}, [row("Trips", months)]));
  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  fireEvent.click(screen.getByRole("button", { name: "Trips, 2026, $0" }));
  expect(opened(onOpen)).toEqual(["Trips", "2026"]);
});

test("doesn’t keep the tooltip of a segment that’s gone", () => {
  renderCard(["2025-12", "2026-01"]);
  fireEvent.mouseMove(screen.getByRole("button", { name: "Rent, Dec 2025, $1,000" }));
  expect(document.querySelector(".tooltip")?.textContent).toContain("Dec 2025");
  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  expect(document.querySelector(".tooltip")).toBeNull();
});

test("ranks the categories of a single month, and can’t be folded away then", () => {
  const onOpen = renderCard(["2025-12"]);
  expect(screen.queryByRole("button", { name: "Breakdown" })).toBeNull();
  const rows = screen.getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(rows).toEqual(["Rent$1,00071%", "Food$40029%"]);
  fireEvent.click(screen.getByRole("button", { name: /Rent/ }));
  expect(opened(onOpen)).toEqual(["Rent", "2025-12"]);
});

test("shows a refund in a single month as less than nothing", () => {
  renderCard(["2026-01"]);
  const rows = screen.getAllByRole("listitem").map(({ textContent }) => textContent);
  expect(rows).toEqual(["Rent$1,00077%", "Food$30023%", "Trips−$200-15%"]);
  const [rent, , trips] = [...document.querySelectorAll<HTMLElement>(".ranked-track span")];
  expect(rent?.style.marginLeft).toBe(trips?.style.width);
});

test("says so when there’s none", () => {
  renderCard(["2025-12"]);
  fireEvent.click(screen.getByRole("radio", { name: "Income" }));
  expect(screen.getByText("No income in this month.")).toBeDefined();
});
