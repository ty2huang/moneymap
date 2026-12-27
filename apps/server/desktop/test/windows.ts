// Builds the Windows app and uses it the way a person does, with a server that has made-up records. It works through the web
// view's debugging port, which the ones on other systems don't have.
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout } from "node:timers/promises";
import { type Browser, chromium } from "playwright-core";

const DEBUGGING_PORT = 9333;
const START_LIMIT_MS = 60_000;

const desktop = dirname(import.meta.dirname);
const work = mkdtempSync(join(tmpdir(), "moneymap-desktop-"));
const data = join(work, "data");
const server = join(work, "moneymap-server.exe");
const app = join(work, "moneymap-server-desktop.exe");
const screenshot = join(desktop, "bin", "screenshot.png");

async function connect(): Promise<Browser> {
  for (const deadline = Date.now() + START_LIMIT_MS; ; ) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${DEBUGGING_PORT}`);
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await setTimeout(500);
    }
  }
}

const running: ChildProcess[] = [];
try {
  execFileSync("go", ["build", "-o", server, "./cmd/moneymap-server"], {
    cwd: dirname(desktop),
    stdio: "inherit",
  });
  execFileSync(
    "go",
    [
      "build",
      "-tags",
      "production",
      "-ldflags",
      `-H windowsgui -X main.debuggingPort=${DEBUGGING_PORT}`,
      "-o",
      app,
      ".",
    ],
    { cwd: desktop, stdio: "inherit" },
  );
  running.push(
    spawn(server, ["run", "-local", "-sample", "-data", data, "-addr", "127.0.0.1:47890"], {
      stdio: "inherit",
    }),
    // The installed server's, which has to leave the other one alone.
    spawn(app, ["-tray"], { stdio: "inherit" }),
    spawn(app, ["-tray", "-data", data], { stdio: "inherit" }),
  );
  // The first one only shows its icon, and opens its window for the second.
  await setTimeout(5000);
  execFileSync(app, ["-data", data], { stdio: "inherit" });

  const browser = await connect();
  const [context] = browser.contexts();
  if (!context) throw new Error("The web view has no context");
  const page = context.pages()[0] ?? (await context.waitForEvent("page"));
  try {
    await page.getByRole("button", { name: "Backups" }).click();
    await page.getByLabel("Day").selectOption("Fridays");
    await page.getByRole("button", { name: "Back up now" }).click();
    await page.getByRole("heading", { name: "Backup successful" }).waitFor();
    await page.getByRole("button", { name: "OK" }).click();
    await page.getByRole("heading", { name: "Your records are online" }).waitFor();
    await page.getByRole("button", { name: "Backups" }).click();
    await page.getByText("Last one today").waitFor();
    await page.getByRole("button", { name: "Restore a backup…" }).click();
    await page.getByRole("button", { name: "Restore the latest" }).click();
    await page.getByRole("button", { name: "Replace and restore" }).click();
    await page.getByRole("heading", { name: "Restored" }).waitFor();
    await page.getByRole("button", { name: "Close" }).last().click();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("heading", { name: "Your records are online" }).waitFor();
    if (readdirSync(join(data, "backups")).length === 0) throw new Error("There’s no backup");
    execFileSync(server, ["stop", "-data", data], { stdio: "inherit" });
    await page.getByRole("heading", { name: "MoneyMap Server isn’t running" }).waitFor();
  } finally {
    await page.screenshot({ path: screenshot });
  }
  await browser.close();
} finally {
  for (const program of running) program.kill();
}
