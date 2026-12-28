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

function renderCard(months: string[], sections = [expenses], net = row("net", {})) {
  const onOpen = vi.fn();
  const client = {} as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  render(
    <HouseholdContext value={{ client, me, people: [me] }}>
      <BreakdownCard
        sections={sections}
        pivot={{ sections, net }}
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
  fireEvent.click(screen.getByRole("button", { name: "Food, Jan 2026, $300.00" }));
  expect(opened(onOpen)).toEqual(["Food", "2026-01"]);

  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  fireEvent.click(screen.getByRole("button", { name: "Trips, 2026, −$200.00" }));
  expect(opened(onOpen)).toEqual(["Trips", "2026"]);
});

test("is one stop for the keyboard, with arrow keys between the segments", () => {
  renderCard(["2025-12", "2026-01"]);
  const segments = screen.getAllByRole("button", { name: /20\d\d/ });
  const stops = segments.filter((segment) => segment.tabIndex === 0);
  expect(stops.map((stop) => stop.getAttribute("aria-label"))).toEqual([
    "Rent, Jan 2026, $1,000.00",
  ]);

  const focused = () => document.activeElement?.getAttribute("aria-label");
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key });
  screen.getByRole("button", { name: "Food, Dec 2025, $400.00" }).focus();
  press("ArrowDown");
  expect(focused()).toBe("Rent, Dec 2025, $1,000.00");
  press("ArrowRight");
  expect(focused()).toBe("Rent, Jan 2026, $1,000.00");
  // It's below zero, although it's also the smallest.
  press("ArrowDown");
  expect(focused()).toBe("Trips, Jan 2026, −$200.00");
  press("ArrowUp");
  press("ArrowUp");
  expect(focused()).toBe("Food, Jan 2026, $300.00");
});

test("still opens what comes to zero", () => {
  const months = { "2025-11": 100_00, "2025-12": -100_00, "2026-01": 100_00, "2026-02": -100_00 };
  const onOpen = renderCard(Object.keys(months), [row("expense", {}, [row("Trips", months)])]);
  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  fireEvent.click(screen.getByRole("button", { name: "Trips, 2026, $0.00" }));
  expect(opened(onOpen)).toEqual(["Trips", "2026"]);
});

test("doesn’t keep the tooltip of a segment that’s gone", () => {
  renderCard(["2025-12", "2026-01"]);
  fireEvent.mouseMove(screen.getByRole("button", { name: "Rent, Dec 2025, $1,000.00" }));
  expect(document.querySelector(".tooltip")?.textContent).toContain("Dec 2025");
  fireEvent.click(screen.getByRole("radio", { name: "Yearly" }));
  expect(document.querySelector(".tooltip")).toBeNull();
});

const byCategory = () => fireEvent.click(screen.getByRole("radio", { name: "By category" }));
const rankedRows = () => screen.getAllByRole("listitem").map(({ textContent }) => textContent);

test("has the same charts for a single month", () => {
  const onOpen = renderCard(["2025-12"]);
  expect(screen.getByRole("button", { name: "Food, Dec 2025, $400.00" })).toBeDefined();
  byCategory();
  expect(rankedRows()).toEqual(["Rent$1,000.0071%", "Food$400.0029%"]);
  fireEvent.click(screen.getByRole("button", { name: /^Rent/ }));
  expect(opened(onOpen)).toEqual(["Rent", "all"]);
});

const home = row("Home", { "2025-12": 180_00, "2026-01": 150_00 }, [
  row("Hydro", { "2025-12": 100_00, "2026-01": 150_00 }),
  row("Internet", { "2025-12": 80_00 }),
]);
const report = [
  row("income", {}, [row("Pay", { "2025-12": 500_00, "2026-01": 100_00 })]),
  row("expense", {}, [home, row("Gifts", { "2025-12": 20_00 })]),
  row("accounts", {}, [row("Loan interest", { "2025-12": 50_00 })]),
];
const net = row("net", { "2025-12": 250_00, "2026-01": -50_00 });

test("draws what came in beside what went out, with the net above", () => {
  renderCard(["2025-12", "2026-01"], report, net);
  const names = screen
    .getAllByRole("button", { name: /Dec 2025/ })
    .map((segment) => segment.getAttribute("aria-label"));
  expect(names).toEqual([
    "Pay, Dec 2025, $500.00",
    "Home, Dec 2025, $180.00",
    "Gifts, Dec 2025, $20.00",
    "Loan interest, Dec 2025, $50.00",
  ]);
  const nets = [...document.querySelectorAll(".breakdown-total")];
  expect(nets.map(({ textContent }) => textContent)).toEqual(["+$250.00", "−$50.00"]);

  fireEvent.click(screen.getByRole("radio", { name: "Expenses" }));
  expect(screen.queryByRole("button", { name: /^(Pay|Loan interest), / })).toBeNull();
});

test("has every category in the list, and the same net as the table", () => {
  renderCard(["2025-12", "2026-01"], report, net);
  byCategory();
  expect(screen.getByText("+$200.00")).toBeDefined();
  expect(rankedRows()).toEqual([
    "Pay$600.00100%",
    "Home$330.0094%",
    "Gifts$20.006%",
    "Loan interest$50.00100%",
  ]);
});

test("shows a category on its own, by its subcategories", () => {
  const onOpen = renderCard(["2025-12", "2026-01"], report, net);
  fireEvent.click(screen.getByRole("button", { name: "Home" }));
  fireEvent.click(screen.getByRole("button", { name: "Hydro, Jan 2026, $150.00" }));
  expect(opened(onOpen)).toEqual(["Hydro", "2026-01"]);
  expect(screen.queryByRole("button", { name: /^Pay, / })).toBeNull();
  byCategory();
  expect(rankedRows()).toEqual(["Hydro$250.0076%", "Internet$80.0024%"]);
  expect(screen.getByRole("heading", { level: 3 }).textContent).toBe("Home$330.00");

  fireEvent.click(screen.getByRole("button", { name: "Show all categories" }));
  // Back to where they were.
  expect(document.activeElement?.textContent).toContain("Home");
  fireEvent.click(screen.getByRole("button", { name: "See Gifts over time" }));
  expect(screen.getByRole("button", { name: "Gifts, Dec 2025, $20.00" })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Hydro, / })).toBeNull();
});

test("keeps focus in the card after a small category was on its own", () => {
  const months = ["2025-12"];
  const small = [row("Gym", { "2025-12": 1_00 }), row("Books", { "2025-12": 2_00 })];
  renderCard(months, [row("expense", {}, [row("Rent", { "2025-12": 1000_00 }), ...small])]);
  byCategory();
  fireEvent.click(screen.getByRole("button", { name: "See Gym over time" }));
  fireEvent.click(screen.getByRole("button", { name: "Show all categories" }));
  expect(screen.queryByRole("button", { name: "Gym" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "Breakdown" }));
});

test("draws no bar higher than one with a larger amount", () => {
  const months = ["2025-11", "2025-12", "2026-01"];
  const names = ["Rent", "Food", "Trips", "Pets", "Gym"];
  const rows = names.map((name) => row(name, { "2025-11": 2000_00, "2025-12": 1_00 }));
  renderCard(months, [row("expense", {}, [...rows, row("Car", { "2026-01": 100_00 })])]);
  const heightIn = (month: string) =>
    screen
      .getAllByRole("button", { name: new RegExp(month) })
      .reduce((sum, { style }) => sum + Number.parseFloat(style.getPropertyValue("--height")), 0);
  expect(heightIn("Dec 2025")).toBeLessThanOrEqual(heightIn("Jan 2026"));
});

test("has a place to click for each, apart from what’s drawn of the others", () => {
  const thin = ["Rent", "Food", "Trips", "Pets"].map((name) =>
    row(name, { "2025-11": 10_000_00, "2025-12": 10_00 }),
  );
  const months = ["2025-11", "2025-12"];
  renderCard(months, [row("expense", {}, [...thin, row("Car", { "2025-12": 5000_00 })])]);
  const boxes = screen.getAllByRole("button", { name: /Dec 2025/ }).map(({ style }) => {
    const px = (name: string) => Number.parseFloat(style.getPropertyValue(name));
    const [top, bottom] = [px("top"), px("top") + px("height")];
    const drawn = { top: top + px("--top"), bottom: top + px("--top") + px("--height") };
    return { target: { top, bottom }, drawn };
  });
  expect(boxes).toHaveLength(5);
  const rounding = 0.01;
  for (const { target } of boxes) {
    expect(target.bottom - target.top).toBeGreaterThanOrEqual(4 - rounding);
    const others = boxes.filter((box) => box.target !== target);
    for (const { top, bottom } of others.flatMap((box) => [box.target, box.drawn])) {
      expect(top >= target.bottom - rounding || bottom <= target.top + rounding).toBe(true);
    }
  }
});

test("shows a refund in a single month as less than nothing", () => {
  renderCard(["2026-01"]);
  byCategory();
  expect(rankedRows()).toEqual(["Rent$1,000.0067%", "Food$300.0020%", "Trips−$200.00−13%"]);
  const [rent, , trips] = [...document.querySelectorAll<HTMLElement>(".ranked-track span")];
  expect(rent?.style.marginLeft).toBe(trips?.style.width);
});

test("says so when there’s none", () => {
  renderCard(["2025-12"], [row("expense", {})]);
  expect(screen.getByText("No income or expenses in this month.")).toBeDefined();
  fireEvent.click(screen.getByRole("radio", { name: "Income" }));
  expect(screen.getByText("No income in this month.")).toBeDefined();
});
