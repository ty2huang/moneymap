import { expect, type Page } from "@playwright/test";
import { test } from "./stack.ts";

const PHONE = { width: 390, height: 844 };

async function openPage(page: Page, name: string) {
  await page.getByRole("navigation").getByRole("link", { name }).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
}

test("a household pairs its home server and keeps its records there", async ({
  context,
  stack,
}) => {
  await stack.signIn(context, "Jordan Lee");
  const computer = await context.newPage();
  await computer.goto("/");
  await computer.getByRole("button", { name: "Create a household" }).click();
  await computer.getByLabel("Household name").fill("The Lee Household");
  await computer.getByRole("button", { name: "Continue" }).click();
  const code = computer.getByLabel("Enter the code it shows");
  // Codes have no I or O, so the server can’t have either of these.
  await code.pressSequentially("IIIIII");
  await expect(computer.getByText("No computer shows this code")).toBeVisible();
  await code.click({ position: { x: 5, y: 5 } });
  await code.press("O");
  await expect(code).toHaveValue("OIIIII");
  await expect(computer.getByText("No computer shows this code")).toBeVisible();
  await code.press("End");
  await code.pressSequentially(await stack.pairingCode());
  await expect(computer.getByRole("button", { name: "Rename" })).toBeVisible();
  await computer.getByRole("button", { name: "Create household" }).click();

  await openPage(computer, "Accounts");
  await computer.getByRole("button", { name: "Add your first account" }).click();
  const account = computer.getByRole("dialog");
  await account.getByLabel("Account name").fill("Everyday Chequing");
  await account.getByLabel("Balance at the start of that day").fill("1000");
  await account.getByRole("button", { name: "Add account" }).click();
  await expect(account).toBeHidden();
  await openPage(computer, "Transactions");

  const phone = await context.newPage();
  await phone.setViewportSize(PHONE);
  await phone.goto("/transactions");
  await phone.getByRole("button", { name: "Add transaction" }).click();
  const transaction = phone.getByRole("dialog");
  await transaction.getByLabel("Amount").fill("45.67");
  await transaction.getByLabel("Paid to / from").fill("Maple Grocer");
  await transaction.getByRole("button", { name: "Add transaction" }).click();
  await expect(transaction).toBeHidden();

  await expect(computer.getByText("Maple Grocer")).toBeVisible();
  // The home server works this out.
  await openPage(computer, "Accounts");
  await expect(computer.getByText("$954.33").first()).toBeVisible();

  await computer.reload();
  await expect(computer.getByText("$954.33").first()).toBeVisible();
  await computer.getByRole("button", { name: "Actions for Everyday Chequing" }).click();
  await computer.getByRole("menuitem", { name: "Change history" }).click();
  const history = computer.getByRole("dialog", { name: "Change history" });
  await expect(history.getByText("Jordan Lee added it")).toBeVisible();
  await computer.keyboard.press("Escape");
  await expect(history).toBeHidden();

  await openPage(computer, "Income & expenses");
  await expect(computer.getByRole("row", { name: "Expenses $46" })).toBeVisible();

  await openPage(computer, "Household");
  await expect(computer.getByText("Last backup")).toBeVisible();
  const backUp = computer.getByRole("button", { name: "Back up now" });
  // Servers up to 0.3.0 can't do this from the web app. They may be tested here too, but not by default.
  if (process.env.MONEYMAP_SERVER && !(await backUp.isVisible())) return;
  await backUp.click();
  const backedUp = computer.getByRole("dialog", { name: "Backup successful" });
  await backedUp.getByRole("button", { name: "OK" }).click();

  await phone.getByRole("button", { name: "Add transaction" }).click();
  await transaction.getByLabel("Amount").fill("12.34");
  await transaction.getByLabel("Paid to / from").fill("Added by mistake");
  await transaction.getByRole("button", { name: "Add transaction" }).click();
  await expect(phone.getByText("Added by mistake")).toBeVisible();

  await computer.getByRole("button", { name: "Restore a backup" }).click();
  await computer.getByRole("button", { name: "Replace and restore" }).click();
  await expect(computer.getByRole("dialog", { name: "Backup restored" })).toBeVisible();
  await expect(phone.getByText("Added by mistake")).toBeHidden();
  await expect(phone.getByText("Maple Grocer")).toBeVisible();
});
