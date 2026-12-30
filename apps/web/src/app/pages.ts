import type { Page } from "@moneymap/client/data/model";
import { APP_ROOT } from "./address";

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

export const pageAt = (address: string): Page | null =>
  PAGES[`/${address.slice(APP_ROOT.length).replace(/\/$/, "")}`] ?? null;
