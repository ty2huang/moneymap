import { mkdir } from "node:fs/promises";
import { expect, type Page } from "@playwright/test";
import {
  addAccount,
  addTransaction,
  approve,
  codeOn,
  createHousehold,
  openPage,
  openTransactionsOnPhone,
} from "../pages.ts";
import { signIn, test } from "../stack.ts";
import { ORIGIN, STARTS_WITHIN_MS } from "../start.ts";
import { codeOnPhone, phoneFor, play } from "./phones.ts";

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

// Chooses who signs in on the page in place of Google's, see ../frontDoor.ts, and gives the link that goes back to the app.
async function choose(address: string, name: string): Promise<string> {
  const page = await fetch(address);
  const href = new RegExp(`href="([^"]+)">Continue as ${name}<`).exec(await page.text())?.[1];
  if (!href) throw new Error(`Nobody on ${page.url} is called ${name}`);
  const answer = await fetch(new URL(href, page.url), { redirect: "manual" });
  const link = answer.headers.get("location");
  if (!link) throw new Error("The page didn't go back to the app");
  return link;
}

// Also after a test that took too long, which doesn't get to its own end.
test.afterEach(async ({ browserName: _ }, testInfo) => {
  const phone = phoneFor(testInfo.project.name);
  if (testInfo.status !== testInfo.expectedStatus) {
    const body = await phone.problems().catch(String);
    await testInfo.attach("phone.log", { body, contentType: "text/plain" });
  }
  await phone.stop?.();
});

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
  if (phone.withoutBrowser) {
    await play(phone, "open-google", folder);
    const page = await phone.withoutBrowser.pageOpened();
    await phone.endInBack?.(APP);
    await phone.withoutBrowser.openLink(await choose(page, "Jordan Lee"));
    await play(phone, "signed-in", folder);
  } else {
    await play(phone, "sign-in", folder);
    await phone.endInBack?.(APP);
    await play(phone, "choose", folder);
  }
  await approve(computer, await codeOnPhone(phone));
  await play(phone, "add", folder);
  await expect(computer.getByText("Corner Coffee", { exact: true })).toBeVisible();

  const browser = context.browser();
  if (!browser) throw new Error("There's no browser for another device");
  const laptop = await browser.newContext({ baseURL: ORIGIN });
  await signIn(stack, laptop, "Jordan Lee");
  const newDevice = await laptop.newPage();
  await newDevice.goto("/app/");
  await play(phone, "approve", folder, { CODE: await codeOn(newDevice) });
  await expect(newDevice.getByRole("navigation")).toBeVisible();
  // Otherwise nextServer could find this one's connection to the server.
  await laptop.close();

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
