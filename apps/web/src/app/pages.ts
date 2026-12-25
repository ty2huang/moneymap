import type { Page } from "@moneymap/client/data/model";

const PAGES: Record<string, Page> = {
  "/": "overview",
  "/transactions": "transactions",
  "/transfers": "transfers",
  "/investments": "investments",
  "/accounts": "accounts",
  "/holdings": "holdings",
  "/assets": "assets",
  "/contribution-limits": "contributionLimits",
  "/income-expenses": "incomeExpenses",
  "/net-worth": "netWorth",
  "/categories": "categories",
  "/household": "household",
  "/preferences": "preferences",
  "/home-server": "homeServer",
};

export const pageAt = (path: string): Page | null => PAGES[path.replace(/(?<=.)\/$/, "")] ?? null;
