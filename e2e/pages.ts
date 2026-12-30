import { type BrowserContext, expect, type Page } from "@playwright/test";
import type { Stack } from "./start.ts";

// What more than one test does in the web app.

export async function openPage(page: Page, name: string) {
  await page.getByRole("navigation").getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

/** The first step of creating a household. */
export async function nameHousehold(page: Page) {
  await page.goto("/app/");
  await page.getByRole("button", { name: "Create a household" }).click();
  await page.getByLabel("Household name").fill("The Lee Household");
  await page.getByRole("button", { name: "Continue" }).click();
}

/** The second step. After a wrong code, the caret has to be at its end, where typing starts a new one. */
export async function pairHousehold(page: Page, stack: Stack) {
  await page.getByLabel("Enter the code it shows").pressSequentially(await stack.pairingCode());
  await expect(page.getByRole("button", { name: "Rename" })).toBeVisible();
  await page.getByRole("button", { name: "Create household" }).click();
}

export async function createHousehold(page: Page, stack: Stack) {
  await nameHousehold(page);
  await pairHousehold(page, stack);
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
  await page.goto("/app/transactions");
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

/** On a device that shows a code. */
export async function codeOn(page: Page): Promise<string> {
  const code = page.getByText(/^Code \d/);
  return (await code.innerText()).replace(/\D/g, "");
}

/** On a device that's linked, which asks by itself. */
export async function approve(page: Page, code: string) {
  const question = page.getByRole("dialog", { name: "Is this your new device?" });
  await question.getByLabel("Type the code it shows").pressSequentially(code);
  await question.getByRole("button", { name: "Approve" }).click();
}

export async function startAgain(page: Page) {
  await page.getByRole("button", { name: "I’ve lost all my other devices" }).click();
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByRole("heading", { name: "Get back in" })).toBeVisible();
}
