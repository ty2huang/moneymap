import { type BrowserContext, expect, type Page } from "@playwright/test";
import type { Stack } from "./start.ts";

// What more than one test does in the web app.

export async function openPage(page: Page, name: string) {
  await page.getByRole("navigation").getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

export async function createHousehold(page: Page, stack: Stack) {
  await page.goto("/");
  await page.getByLabel("Household name").fill("The Lee Household");
  await page.getByLabel("Server pairing code").fill(await stack.pairingCode());
  await expect(page.getByLabel("Computer name")).not.toBeEmpty();
  await page.getByRole("button", { name: "Create household" }).click();
}

export async function addAccount(page: Page) {
  await openPage(page, "Accounts");
  await page.getByRole("button", { name: "Add your first account" }).click();
  const account = page.getByRole("dialog");
  await account.getByLabel("Account name").fill("Everyday Chequing");
  await account.getByLabel("Balance at the start of that day").fill("1000");
  await account.getByRole("button", { name: "Add account" }).click();
  await expect(account).toBeHidden();
}

/** The web app the size of a phone. */
export async function openTransactionsOnPhone(context: BrowserContext) {
  const page = await context.newPage();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/transactions");
  return page;
}

/** Only works on a phone's page: on a computer, transactions are typed into the sheet. */
export async function addTransaction(page: Page, amount: string, payee: string) {
  await page.getByRole("button", { name: "Add transaction" }).click();
  const transaction = page.getByRole("dialog");
  await transaction.getByLabel("Amount").fill(amount);
  await transaction.getByLabel("Paid to / from").fill(payee);
  await transaction.getByRole("button", { name: "Add transaction" }).click();
  await expect(transaction).toBeHidden();
}
