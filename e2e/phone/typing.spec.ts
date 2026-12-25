import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { availableParallelism } from "node:os";
import type { Page } from "@playwright/test";
import { addAccount, createHousehold, openPage } from "../pages.ts";
import { signIn, test } from "../stack.ts";
import { ORIGIN } from "../start.ts";
import { phoneFor, play } from "./phones.ts";

test("typing trial", async ({ context, stack }, testInfo) => {
  test.setTimeout(40 * 60_000);
  const phone = phoneFor(testInfo.project.name);
  const folder = testInfo.outputPath("phone");
  await mkdir(folder, { recursive: true });
  const start = Date.now();
  const say = (text: string) =>
    console.log(`TRIAL ${((Date.now() - start) / 1000).toFixed(1)} ${text}`);
  const listener = createServer((request, response) => {
    let body = "";
    request.on("data", (part) => {
      body += part;
    });
    request.on("end", () => {
      say(body);
      response.end("ok");
    });
  }).listen(5999);
  const attempt = async (flow: string) => {
    try {
      await play(phone, flow, folder);
      say(`${flow} done`);
    } catch (error) {
      say(`${flow} FAILED ${String(error).slice(0, 6000)}`);
    }
  };
  const showAmounts = async (page: Page) => {
    await page.waitForTimeout(20_000);
    say((await page.locator("main").innerText()).replaceAll("\n", " | "));
  };

  await signIn(stack, context, "Jordan Lee");
  const computer = await context.newPage();
  await createHousehold(computer, stack);
  await addAccount(computer);
  await openPage(computer, "Transactions");
  await phone.install(process.env.MONEYMAP_APP ?? "");
  await phone.share([Number(new URL(ORIGIN).port)]);
  await play(phone, "sign-in", folder);
  await attempt("typing-start");
  const busy = Array.from({ length: availableParallelism() }, () =>
    spawn("yes", { stdio: "ignore" }),
  );
  await attempt("typing-app");
  await attempt("typing-payee");
  await attempt("typing-contacts");
  for (const one of busy) one.kill();
  await showAmounts(computer);
  listener.close();
});
