import type { Account } from "@moneymap/client/data/model";
import type { Position } from "@moneymap/client/holdings/positions";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { HoldingsTable } from "./HoldingsTable";

afterEach(cleanup);

const position = (patch: Partial<Position> = {}): Position => ({
  accountId: "tfsa",
  symbol: "XEQT",
  exchange: "TSX",
  name: "",
  currency: "CAD",
  shares: 10,
  averagePrice: 30_00,
  price: 40_00,
  priceFrom: null,
  value: 400_00,
  gain: 100_00,
  valueHome: 400_00,
  gainHome: 100_00,
  isMissingTrades: false,
  isUnclear: false,
  ...patch,
});

const inDollars = (patch: Partial<Position> = {}) =>
  position({
    symbol: "VTI",
    exchange: "NYSE",
    currency: "USD",
    value: 200_00,
    gain: 50_00,
    valueHome: 275_31,
    gainHome: 68_83,
    ...patch,
  });

const accounts = new Map([["tfsa", { name: "Investing" } as Account]]);

function renderRows(positions: Position[]) {
  render(
    <HoldingsTable
      positions={positions}
      accounts={accounts}
      home="CAD"
      canEdit
      closed={new Set()}
      onToggle={() => {}}
      onOpenStock={() => {}}
      onOpenPrice={() => {}}
    />,
  );
  // The amounts in each row, by the start of its heading.
  return (heading: string) => {
    const row = screen
      .getAllByRole("row")
      .find((row) => row.querySelector("tbody th, tfoot th")?.textContent?.startsWith(heading));
    return [...(row?.querySelectorAll("td.is-total") ?? [])].map((cell) => cell.textContent);
  };
}

test("converts only the estimated total, under a subtotal for each currency", () => {
  const amountsIn = renderRows([inDollars(), position()]);
  expect(amountsIn("VTI")).toEqual(["US$200.00", expect.stringMatching(/US\$50\.00.*33\.3%/)]);
  expect(amountsIn("CAD subtotal")[0]).toBe("$400.00");
  expect(amountsIn("USD subtotal")[0]).toBe("US$200.00");
  expect(amountsIn("Estimated total in CAD")[0]).toBe("$675.31");
});

test("has one total when everything is in the household’s currency", () => {
  const amountsIn = renderRows([position()]);
  expect(amountsIn("Total")[0]).toBe("$400.00");
  expect(screen.queryByText(/subtotal|Estimated/)).toBeNull();
});

test("adds up the long and short positions in each currency by itself", () => {
  const amountsIn = renderRows([
    position(),
    inDollars(),
    inDollars({ symbol: "SPY", shares: -1, value: -90_00, valueHome: -123_89 }),
  ]);
  expect(amountsIn("Long")[0]).toBe("$400.00US$200.00");
  expect(amountsIn("Short")[0]).toBe("−US$90.00");
  expect(amountsIn("Estimated net total in CAD")[0]).toBe("$551.42");
});
