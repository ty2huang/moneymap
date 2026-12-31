import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";
import type { System } from "./SystemLogo";

vi.mock("../cloud/api", () => ({ users: { getMe: () => new Promise(() => {}) } }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function renderFor(system: System | undefined, Page = DownloadPage) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page system={system} />
      <Toasts />
    </QueryClientProvider>,
  );
}

const LATEST = "https://github.com/ty2huang/moneymap/releases/latest/download";
const STAGING = "https://github.com/ty2huang/moneymap/releases/download/staging";
const ANDROID = "https://github.com/ty2huang/moneymap/releases/download/android/MoneyMap.apk";

// The page's top, above the list of everything.
const focus = () => {
  const top = screen.getByRole("heading", { level: 1 }).parentElement?.parentElement;
  if (!top) throw new Error("the page has no top");
  return within(top);
};
const all = () => within(screen.getByRole("main"));
const files = () =>
  all()
    .getAllByRole("link", { name: /^Download for/ })
    .map((link) => link.getAttribute("href"));

test.each([
  ["windows", "MoneyMap Server for Windows", "Download for Windows"],
  ["mac", "MoneyMap Server is coming soon to Mac", "Open MoneyMap"],
  ["android", "MoneyMap for Android", "Download for Android"],
  ["iphone", "MoneyMap is coming soon to iPhone and iPad", "Open MoneyMap"],
] as const)("puts what's for %s on top", (system, title, button) => {
  renderFor(system);
  focus().getByRole("heading", { name: title });
  focus().getByRole("link", { name: button });
});

test("puts the command on top on Linux, and leads to the desktop app too", () => {
  renderFor("linux");
  focus().getByRole("heading", { name: "MoneyMap Server for Linux" });
  focus().getByText(`curl -fsSL ${LATEST}/install.sh | sh`);
  expect(focus().getByRole("link", { name: "a desktop app" }).getAttribute("href")).toBe(
    "#desktop",
  );
  expect(document.getElementById("desktop")?.textContent).toContain("MoneyMap Server Desktop");
});

const DESKTOP = "MoneyMap Server Desktop";
const CLI = "MoneyMap Server CLI";
const MOBILE = "MoneyMap Mobile App";

test.each([
  ["windows", [DESKTOP, CLI, MOBILE], "Windows"],
  ["linux", [CLI, DESKTOP, MOBILE], "Linux"],
  ["mac", [DESKTOP, CLI, MOBILE], "Mac"],
  ["android", [MOBILE, DESKTOP, CLI], "Android"],
  ["iphone", [MOBILE, DESKTOP, CLI], "iPhone and iPad"],
  [undefined, [DESKTOP, CLI, MOBILE], "Windows"],
] as const)("lists everything on %s, with its own first", (system, products, first) => {
  renderFor(system);
  const names = (level: number) =>
    all()
      .getAllByRole("heading", { level })
      .map((heading) => heading.textContent);
  expect(names(2)).toEqual(products);
  expect(names(3)[0]).toBe(first);
  expect(names(3).toSorted()).toEqual(
    ["Windows", "Linux", "Mac", "Windows", "Linux", "Mac", "Android", "iPhone and iPad"].toSorted(),
  );
  expect(all().getAllByText("Coming soon")).toHaveLength(3);
  expect(files().toSorted()).toEqual(
    [
      `${LATEST}/MoneyMap-Server-Setup.exe`,
      `${LATEST}/moneymap-server-linux-amd64.deb`,
      `${LATEST}/moneymap-server-linux-arm64.deb`,
      ANDROID,
    ].toSorted(),
  );
});

test("shows a code to scan only where there's no phone yet", () => {
  renderFor("windows");
  all().getByRole("img", { name: "QR code for this page" });
  cleanup();
  renderFor("android");
  expect(all().queryByRole("img", { name: "QR code for this page" })).toBeNull();
});

test("only offers the staging server and app on staging", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_STAGING", "true");
  const { DownloadPage: StagingPage } = await import("./DownloadPage");
  renderFor("windows", StagingPage);
  screen.getByRole("heading", { name: "MoneyMap Server (Staging) for Windows" });
  screen.getByRole("heading", { name: "MoneyMap Staging Mobile App" });
  expect(focus().getByRole("link", { name: "Download for Windows" }).getAttribute("href")).toBe(
    `${STAGING}/MoneyMap-Server-Staging-Setup.exe`,
  );
  expect(files()).toEqual([
    `${STAGING}/MoneyMap-Server-Staging-Setup.exe`,
    `${STAGING}/moneymap-server-staging-linux-amd64.deb`,
    `${STAGING}/moneymap-server-staging-linux-arm64.deb`,
    `${STAGING}/MoneyMap-Staging.apk`,
  ]);
  screen.getByText(`irm ${STAGING}/install.ps1 | iex`);
  screen.getByText(`curl -fsSL ${STAGING}/install.sh | sh`);
  expect(screen.getByRole("link", { name: "Setup guide" }).getAttribute("href")).toMatch(
    /#the-staging-server$/,
  );
});

function copyCommands(system: string, writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  renderFor("linux");
  const buttons = screen.getAllByRole("button", { name: `Copy the command for ${system}` });
  for (const button of buttons) fireEvent.click(button);
}

test.each([
  ["Windows", [`irm ${LATEST}/install.ps1 | iex`]],
  // At the top and in the list.
  ["Linux", Array(2).fill(`curl -fsSL ${LATEST}/install.sh | sh`)],
])("copies the whole command for %s", async (system, commands) => {
  const writeText = vi.fn(async (_text: string) => {});
  copyCommands(system, writeText);
  await screen.findByText("Copied");
  expect(writeText.mock.calls.flat()).toEqual(commands);
});

test("says so when the browser refuses to copy", async () => {
  copyCommands("Windows", () => Promise.reject(new Error("refused")));
  await screen.findByText(/couldn’t be copied/);
});

test.each(["windows", "mac", "android", undefined] as const)(
  "explains Windows's warning once on %s",
  (system) => {
    renderFor(system);
    expect(screen.getAllByText(/If Windows warns you/)).toHaveLength(1);
  },
);
