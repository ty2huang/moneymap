import { mkdir } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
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

const APP = "io.github.ty2huang.moneymap.staging";

const portOf = (url: string) => Number(new URL(url).port);

let lastPort = 0;
// The port of the home server that the page connects to next.
async function nextServer(page: Page) {
  const socket = await page.waitForEvent("websocket", {
    predicate: (made) => made.url().endsWith("/ws") && portOf(made.url()) !== lastPort,
    timeout: 2 * STARTS_WITHIN_MS,
  });
  lastPort = portOf(socket.url());
  return lastPort;
}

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
  const connected = nextServer(computer);
  await createHousehold(computer, stack);
  await addAccount(computer);
  await openPage(computer, "Transactions");

  await phone.install(app);
  await phone.share([portOf(ORIGIN), await connected]);
  await play(phone, "sign-in", folder);
  await phone.endInBack?.(APP);
  await play(phone, "add", folder);
  await expect(computer.getByText("Corner Coffee", { exact: true })).toBeVisible();

  await stack.stopServer();
  await play(phone, "offline", folder);
  const backOnline = nextServer(computer);
  stack.startServer();
  await phone.share([await backOnline]);
  // The app was closed before the server got it, so it sent what it had kept.
  await expect(computer.getByText("Bus fare", { exact: true })).toBeVisible({
    timeout: 2 * STARTS_WITHIN_MS,
  });

  await addTransaction(await openTransactionsOnPhone(context), "45.67", "Maple Grocer");
  await play(phone, "look", folder);
  await openPage(computer, "Accounts");
  // The phone deleted the coffee.
  await expect(computer.getByText("$950.98").first()).toBeVisible();
});
