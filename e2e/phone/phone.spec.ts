import { mkdir } from "node:fs/promises";
import { expect } from "@playwright/test";
import {
  addAccount,
  addTransaction,
  createHousehold,
  openPage,
  openTransactionsOnPhone,
} from "../pages.ts";
import { signIn, test } from "../stack.ts";
import { ORIGIN, STARTS_WITHIN_MS } from "../start.ts";
import { phoneFor, play } from "./phones.ts";

test("a phone signs in and shares the household's records", async ({
  context,
  stack,
}, testInfo) => {
  const app = process.env.MONEYMAP_APP;
  if (!app) throw new Error("MONEYMAP_APP has to be the path of the app");
  const phone = phoneFor(testInfo.project.name);
  const folder = testInfo.outputPath("phone");
  await mkdir(folder, { recursive: true });

  await signIn(stack, context, "Jordan Lee");
  const computer = await context.newPage();
  const connected = computer.waitForEvent("websocket", {
    predicate: (socket) => socket.url().endsWith("/ws"),
    // Creating the household comes first.
    timeout: 2 * STARTS_WITHIN_MS,
  });
  await createHousehold(computer, stack);
  await addAccount(computer);
  await openPage(computer, "Transactions");
  const homeServer = new URL((await connected).url());

  await phone.install(app);
  await phone.share([Number(new URL(ORIGIN).port), Number(homeServer.port)]);
  await play(phone, "add", folder);
  await expect(computer.getByText("Corner Coffee")).toBeVisible();

  stack.pauseServer();
  try {
    await play(phone, "offline", folder);
  } finally {
    stack.resumeServer();
  }
  // The phone closed the app before the server got it, and the app sent it once it was open again.
  await expect(computer.getByText("Bus fare")).toBeVisible({ timeout: 60_000 });

  await addTransaction(await openTransactionsOnPhone(context), "45.67", "Maple Grocer");
  await play(phone, "look", folder);
  await openPage(computer, "Accounts");
  // The phone deleted the coffee.
  await expect(computer.getByText("$950.98").first()).toBeVisible();
});
