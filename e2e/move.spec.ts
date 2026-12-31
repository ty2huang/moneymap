import { expect } from "@playwright/test";
import { addAccount, createHousehold, openPage } from "./pages.ts";
import { signIn, test } from "./stack.ts";

test.use({ stackName: "move" });

test("a household moves to the computer whose code an owner types", async ({ context, stack }) => {
  await signIn(stack, context, "Jordan Lee");
  const page = await context.newPage();
  await createHousehold(page, stack);
  await addAccount(page);

  const newComputer = await stack.startNewComputer();
  await openPage(page, "Household");
  await page.getByRole("button", { name: "Move to another computer" }).click();
  const move = page.getByRole("dialog", { name: "Move to another computer" });
  await move
    .getByLabel("Enter the code it shows")
    .pressSequentially(await newComputer.pairingCode());
  await move.getByRole("button", { name: "Rename" }).click();
  await move.getByLabel("Computer name").fill("Attic PC");
  await move.getByRole("button", { name: "Move", exact: true }).click();
  await expect(move).toBeHidden();

  const code = page.getByLabel("Enter the code it shows");
  const isRight = page.getByRole("button", { name: "It’s the right computer" });
  // Older servers don't ask for a code.
  if (process.env.MONEYMAP_SERVER) await expect(code.or(isRight)).toBeVisible({ timeout: 60_000 });
  else await expect(code).toBeVisible({ timeout: 30_000 });
  if (await code.isVisible()) {
    const shown = await newComputer.moveCode();
    await code.pressSequentially(shown === "222222" ? "333333" : "222222");
    await page.getByRole("button", { name: "Copy the records" }).click();
    await expect(page.getByText("That’s not the code it shows")).toBeVisible({ timeout: 25_000 });
    await code.pressSequentially(shown);
    await page.getByRole("button", { name: "Copy the records" }).click();
    await expect(code).toBeHidden({ timeout: 25_000 });
  }

  await expect(isRight).toBeVisible({ timeout: 60_000 });
  await isRight.click();
  await expect(page.getByText("Attic PC").first()).toBeVisible();
  await openPage(page, "Accounts");
  await expect(page.getByText("$1,000.00").first()).toBeVisible();
});
