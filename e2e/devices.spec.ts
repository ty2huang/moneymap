import { type Browser, expect, type Page } from "@playwright/test";
import { approve, codeOn, createHousehold, openPage, startAgain } from "./pages.ts";
import { signIn, test } from "./stack.ts";
import { ORIGIN, type Stack } from "./start.ts";

test.use({ stackName: "devices" });
test.setTimeout(240_000);

async function newDevice(browser: Browser, stack: Stack, name: string): Promise<Page> {
  const context = await browser.newContext({ baseURL: ORIGIN });
  await signIn(stack, context, name);
  return context.newPage();
}

const overview = (page: Page) => page.getByRole("heading", { name: /, (Jordan|Sam)$/ });
// Someone who asked to be let in only looks for the answer every 15 seconds.
const ONCE_LET_IN = { timeout: 30_000 };

test("people approve their own devices, and owners only let in people", async ({
  browser,
  stack,
}) => {
  const computer = await newDevice(browser, stack, "Jordan Lee");
  await createHousehold(computer, stack);
  await expect(overview(computer)).toBeVisible();

  await test.step("a linked device approves a new one, and removes it", async () => {
    const phone = await newDevice(browser, stack, "Jordan Lee");
    await phone.goto("/app/");
    const code = await codeOn(phone);
    await approve(computer, code === "111111" ? "222222" : "111111");
    await expect(computer.getByText("That’s not the code it shows")).toBeVisible();
    await approve(computer, code);
    await expect(overview(phone)).toBeVisible();

    await computer.getByRole("button", { name: /Jordan Lee/ }).click();
    await computer.getByRole("menuitem", { name: "Your devices" }).click();
    await computer
      .getByRole("button", { name: /^Remove/ })
      .last()
      .click();
    await computer.getByRole("button", { name: "Remove device" }).click();
    await expect(phone.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  });

  const linkOn = (page: Page, name: string) => page.getByRole("textbox", { name }).inputValue();

  const sams = await newDevice(browser, stack, "Sam Park");
  await test.step("someone joins with a link", async () => {
    await openPage(computer, "Household");
    await computer.getByRole("button", { name: "Create an invite link" }).click();
    await sams.goto(await linkOn(computer, "Invite link"));
    await sams.getByRole("button", { name: "Ask to join" }).click();
    await computer.getByRole("button", { name: "Admit Sam Park" }).click();
    await expect(overview(sams)).toBeVisible(ONCE_LET_IN);
  });

  await test.step("an owner lets them back in after they lost their devices", async () => {
    const next = await newDevice(browser, stack, "Sam Park");
    await next.goto("/app/");
    await startAgain(next);
    await expect(next.getByText("Ask Jordan for a new invite link")).toBeVisible();
    await computer.getByRole("button", { name: "Send Sam Park a new link" }).click();
    await next.goto(await linkOn(computer, "Invite link for Sam"));
    await computer.keyboard.press("Escape");
    await next.getByRole("button", { name: "Ask to rejoin" }).click();
    await computer.getByRole("button", { name: "Let Sam Park back in" }).click();
    await expect(overview(next)).toBeVisible(ONCE_LET_IN);
    await expect(overview(sams)).toBeHidden();
  });

  await test.step("the only owner gets back in at the home computer", async () => {
    const next = await newDevice(browser, stack, "Jordan Lee");
    await next.goto("/app/");
    await startAgain(next);
    await next.getByRole("button", { name: /^Use the computer of/ }).click();
    await next.getByLabel("Enter the code it shows").pressSequentially(await stack.recoveryCode());
    await next.getByRole("button", { name: /^Open/ }).click();
    await expect(overview(next)).toBeVisible();

    const old = computer.getByRole("dialog", { name: "Use this device too?" });
    await old.getByRole("button", { name: "Approve this device" }).click();
    await approve(next, await codeOn(computer));
    await expect(computer.getByRole("heading", { name: "The Lee Household" })).toBeVisible();
  });
});
