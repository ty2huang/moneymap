import { createStore, type StoreApi } from "zustand/vanilla";
import { type HoldingView, wholeHoldingView } from "../holdings/view";
import { type TradeBook, tradeBook } from "../investments/book";
import { type TradeView, wholeTradeView } from "../investments/view";
import { type ListView, wholeListView } from "../lists/view";
import {
  type IncomeExpensesView,
  type NetWorthView,
  startIncomeExpenses,
  startNetWorth,
} from "../reports/view";
import { type TransactionBook, transactionBook } from "../transactions/book";
import { type TransactionView, wholeView } from "../transactions/view";
import { type TransferBook, transferBook } from "../transfers/book";

export interface Books {
  transactions: TransactionBook;
  transfers: TransferBook;
  trades: TradeBook;
}

export const newBooks = (userId: string): Books => ({
  transactions: transactionBook(userId),
  transfers: transferBook(),
  trades: tradeBook(),
});

// How each page is searched and filtered.
export interface Views {
  transactions: StoreApi<TransactionView>;
  transfers: StoreApi<ListView>;
  trades: StoreApi<TradeView>;
  holdings: StoreApi<HoldingView>;
  incomeExpenses: StoreApi<IncomeExpensesView>;
  netWorth: StoreApi<NetWorthView>;
}

export const newViews = (): Views => ({
  transactions: createStore(() => wholeView),
  transfers: createStore(() => wholeListView),
  trades: createStore(() => wholeTradeView),
  holdings: createStore(() => wholeHoldingView),
  incomeExpenses: createStore(() => startIncomeExpenses),
  netWorth: createStore(() => startNetWorth),
});
