import type { HouseholdClient } from "@moneymap/client/data/client";
import { account } from "@moneymap/client/data/testRecords";
import type { TradeRow } from "@moneymap/client/investments/rows";
import { SecurityList } from "@moneymap/client/investments/SecurityList";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import type { SheetContext } from "./columns";
import { TradeForm } from "./TradeForm";

afterEach(cleanup);

const held: TradeRow = {
  id: "t",
  date: "2026-12-01",
  side: "buy",
  accountId: "tfsa",
  symbol: "T",
  exchange: "TSX",
  shares: 1,
  price: 1,
  fee: 0,
  description: "",
  currency: "CAD",
  name: "",
  isUnclear: false,
};

function openForm(rows = [held]) {
  const client = {
    store: createStore(() => ({ status: "live", reportsVersion: 1 })),
    ask: async () => ({ case: "error", value: {} }),
  } as unknown as HouseholdClient;
  const context: SheetContext = {
    accounts: [account("tfsa", { type: "tfsa" })],
    accountName: (id: string) => id,
    getRows: () => rows,
    securities: new SecurityList(client),
    home: "CAD",
    canEdit: true,
  };
  const row = { ...held, id: "new", isNew: true, symbol: "", exchange: "" };
  const nothing = vi.fn();
  const me = { userId: "u", name: "Sam", role: "owner" } as const;
  render(
    <QueryClientProvider client={newQueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <TradeForm
          row={row}
          context={context}
          onSave={nothing}
          onRemove={nothing}
          onClose={nothing}
        />
      </HouseholdContext>
    </QueryClientProvider>,
  );
  const symbol = screen.getByLabelText<HTMLInputElement>("Symbol");
  const exchange = screen.getByLabelText<HTMLInputElement>(/^Exchange/);
  const put = (field: HTMLElement, value: string, inputType: string) =>
    fireEvent.input(field, { target: { value }, inputType });
  function type(field: HTMLInputElement, text: string) {
    for (let i = 1; i <= text.length; i++) put(field, text.slice(0, i), "insertText");
  }
  return { symbol, exchange, put, type };
}

test("typing goes past a suggestion that’s the start of it", () => {
  const { symbol, exchange, type } = openForm();
  type(symbol, "TSX:TD");
  expect(symbol.value).toBe("TSX:TD");
  fireEvent.blur(symbol);
  expect([symbol.value, exchange.value]).toEqual(["TD", "TSX"]);
  type(symbol, "AAPL");
  expect(exchange.value).toBe("");
});

test("choosing a suggestion fills in its exchange, and another symbol takes it away", () => {
  const { symbol, exchange, put, type } = openForm();
  put(symbol, "TSX:T", "insertReplacementText");
  expect([symbol.value, exchange.value]).toEqual(["T", "TSX"]);
  type(symbol, "SHOP");
  expect(exchange.value).toBe("");
});

test("an exchange that someone typed stays when the symbol changes", () => {
  const { symbol, exchange, type } = openForm();
  type(exchange, "NYSE");
  type(symbol, "TD");
  expect(exchange.value).toBe("NYSE");
});

test("a suggestion without an exchange doesn’t take away the one that someone typed", () => {
  const { symbol, exchange, put, type } = openForm([{ ...held, exchange: "" }]);
  type(exchange, "NYSE");
  put(symbol, "T", "insertReplacementText");
  expect([symbol.value, exchange.value]).toEqual(["T", "NYSE"]);
});
