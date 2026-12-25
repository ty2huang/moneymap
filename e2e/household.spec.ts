import { expect } from "@playwright/test";
import { addAccount, addTransaction, createHousehold, openPage } from "./pages.ts";
import { signIn, test } from "./stack.ts";

const PHONE = { width: 390, height: 844 };

test("a household pairs its home server and keeps its records there", async ({
  context,
  stack,
}) => {
  await signIn(stack, context, "Jordan Lee");
  const computer = await context.newPage();
  await createHousehold(computer, stack);

  await addAccount(computer);
  await openPage(computer, "Transactions");

  const phone = await context.newPage();
  await phone.setViewportSize(PHONE);
  await phone.goto("/transactions");
  await addTransaction(phone, "45.67", "Maple Grocer");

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

  await addTransaction(phone, "12.34", "Added by mistake");
  await expect(phone.getByText("Added by mistake")).toBeVisible();

  await computer.getByRole("button", { name: "Restore a backup" }).click();
  await computer.getByRole("button", { name: "Replace and restore" }).click();
  await expect(computer.getByRole("dialog", { name: "Backup restored" })).toBeVisible();
  await expect(phone.getByText("Added by mistake")).toBeHidden();
  await expect(phone.getByText("Maple Grocer")).toBeVisible();
});
