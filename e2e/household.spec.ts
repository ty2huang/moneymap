import { expect } from "@playwright/test";
import {
  addAccount,
  addTransaction,
  nameHousehold,
  openPage,
  openTransactionsOnPhone,
  pairHousehold,
} from "./pages.ts";
import { signIn, test } from "./stack.ts";

test("a household pairs its home server and keeps its records there", async ({
  context,
  stack,
}) => {
  await signIn(stack, context, "Jordan Lee");
  const computer = await context.newPage();
  await nameHousehold(computer);
  const code = computer.getByLabel("Enter the code it shows");
  // Codes have no I or O, so the server can’t have either of these.
  await code.pressSequentially("IIIIII");
  await expect(computer.getByText("No computer shows this code")).toBeVisible();
  await code.click({ position: { x: 5, y: 5 } });
  await code.press("O");
  await expect(code).toHaveValue("OIIIII");
  await expect(computer.getByText("No computer shows this code")).toBeVisible();
  await code.press("End");
  await pairHousehold(computer, stack);

  await addAccount(computer);
  await openPage(computer, "Transactions");
  await expect(computer.getByRole("grid", { name: "Transactions" })).toBeFocused();

  const phone = await openTransactionsOnPhone(context);
  await addTransaction(phone, "45.67", "Maple Grocer");

  await expect(computer.getByText("Maple Grocer")).toBeVisible();
  await phone.getByRole("button", { name: "Add transaction" }).click();
  const draft = phone.getByRole("dialog");
  await draft.getByLabel("Paid to / from").fill("Unfinished");
  await stack.stopServer();
  const grid = computer.getByRole("grid", { name: "Transactions" });
  await expect(grid).toHaveAttribute("aria-readonly", "true");
  await expect(computer.getByText("Maple Grocer")).toBeVisible();
  await expect(computer.getByRole("button", { name: "Add transaction" })).toBeHidden();
  await expect(draft.getByLabel("Paid to / from")).toBeDisabled();
  stack.startServer();
  await expect(grid).toHaveAttribute("aria-readonly", "false");
  await expect(draft.getByLabel("Paid to / from")).toBeEnabled();
  await expect(draft.getByLabel("Paid to / from")).toHaveValue("Unfinished");
  await phone.keyboard.press("Escape");
  await expect(draft).toBeHidden();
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
  await computer.getByRole("button", { name: "Actions for Everyday Chequing" }).click();
  await computer.getByRole("menuitem", { name: "View transfers" }).click();
  await expect(computer.getByText("To or from: Everyday Chequing")).toBeVisible();

  await openPage(computer, "Income & expenses");
  await expect(computer.getByRole("row", { name: "Expenses $45.67" })).toBeVisible();

  await computer.getByRole("navigation").getByRole("link", { name: "Overview" }).click();
  await computer
    .getByRole("button", { name: "1 transaction without a category or subcategory" })
    .click();
  await expect(computer.getByText("Maple Grocer")).toBeVisible();
  await computer.goBack();
  await computer.getByRole("link", { name: "Cash & deposits $954.33" }).click();
  await expect(computer.getByRole("heading", { level: 1, name: "Accounts" })).toBeVisible();

  await computer.getByRole("navigation").getByRole("link", { name: "Overview" }).click();
  const gettingStarted = computer.getByRole("region", { name: "Getting started" });
  await expect(gettingStarted.getByText("2 of 6 done")).toBeVisible();
  await gettingStarted.getByRole("button", { name: "Mark “Record transfers” as done" }).click();
  await expect(gettingStarted.getByText("3 of 6 done")).toBeVisible();
  await expect(computer.getByText("Saving…")).toBeHidden();
  // The home server keeps this.
  await computer.reload();
  await expect(gettingStarted.getByText("3 of 6 done")).toBeVisible();

  await openPage(computer, "Assets");
  await computer.getByRole("button", { name: "Add your first asset" }).click();
  const asset = computer.getByRole("dialog");
  await asset.getByLabel("Name").fill("Piano");
  await asset.getByRole("textbox", { name: "Purchase price" }).fill("8200");
  await asset.getByLabel("Purchase date").fill("2024-02-14");
  await asset.getByRole("button", { name: "Add asset" }).click();
  await expect(asset).toBeHidden();
  await expect(computer.getByText("Purchase price · Feb 14, 2024")).toBeVisible();
  await openPage(computer, "Net worth");
  await expect(computer.getByText("$9,154.33").first()).toBeVisible();

  await openPage(computer, "Household");
  await expect(computer.getByRole("button", { name: "About the time zone" })).toBeVisible();
  await expect(computer.getByText("Last backup")).toBeVisible();
  const backUp = computer.getByRole("button", { name: "Back up now" });
  // Servers up to 0.3.0 can't do this from the web app. They may be tested here too, but not by default.
  if (process.env.MONEYMAP_SERVER && !(await backUp.isVisible())) return;
  await backUp.click();
  const backedUp = computer.getByRole("dialog", { name: "Backup successful" });
  await backedUp.getByRole("button", { name: "OK" }).click();

  await addTransaction(phone, "12.34", "Added by mistake");
  await expect(phone.getByText("Added by mistake")).toBeVisible();
  await phone.getByRole("button", { name: "Add transaction" }).click();
  await draft.getByLabel("Paid to / from").fill("Before the restore");

  await computer.getByRole("button", { name: "Restore a backup" }).click();
  await computer.getByRole("button", { name: "Replace and restore" }).click();
  const restored = computer.getByRole("dialog", { name: "Backup restored" });
  await expect(restored).toBeVisible();
  await expect(draft).toBeHidden();
  await expect(phone.getByText("Added by mistake")).toBeHidden();
  await expect(phone.getByText("Maple Grocer")).toBeVisible();

  await restored.getByRole("button", { name: "OK" }).click();
  await openPage(computer, "Preferences");
  const suggested = computer.getByRole("combobox", { name: "Suggested category" });
  // Servers up to 0.4.2 can't save this.
  if (process.env.MONEYMAP_SERVER && !(await suggested.isVisible())) return;
  await suggested.selectOption("Most common");
  await expect(computer.getByText("Suggested category saved")).toBeVisible();
  // The home server keeps this.
  await computer.reload();
  await expect(suggested.locator("option:checked")).toHaveText("Most common");
});
