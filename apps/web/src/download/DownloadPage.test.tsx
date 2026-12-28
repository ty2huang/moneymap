import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Toasts } from "../ui/toast";
import { DownloadPage } from "./DownloadPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0";
const LINUX = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0";
const PHONE = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile";

function renderIn(userAgent: string, writeText = async (_text: string) => {}, Page = DownloadPage) {
  vi.stubGlobal("navigator", { userAgent, clipboard: { writeText } });
  render(
    <>
      <Page />
      <Toasts />
    </>,
  );
}

const LATEST = "https://github.com/ty2huang/moneymap/releases/latest/download";

const mainDownload = () =>
  within(screen.getByRole("banner"))
    .queryByRole("link", { name: /^Download/ })
    ?.getAttribute("href");

const copyCommand = (label: string) =>
  fireEvent.click(screen.getByRole("button", { name: `Copy the command for ${label}` }));

test.each([
  ["the setup program on Windows", WINDOWS, `${LATEST}/MoneyMap-Server-Setup.exe`],
  ["the package on Linux", LINUX, `${LATEST}/moneymap-server-linux-amd64.deb`],
])("offers %s first", (_, userAgent, file) => {
  renderIn(userAgent);
  expect(mainDownload()).toBe(file);
});

// A pull request that changes only this page isn't checked against the files of a release.
test.each([
  ["Download for Windows", "MoneyMap-Server-Setup.exe"],
  ["Download for Linux on x64", "moneymap-server-linux-amd64.deb"],
  ["Download for Linux on ARM64", "moneymap-server-linux-arm64.deb"],
])("links “%s” to %s", (name, file) => {
  renderIn(PHONE);
  expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(`${LATEST}/${file}`);
});

async function renderStagingIn(userAgent: string) {
  vi.resetModules();
  vi.stubEnv("VITE_STAGING", "true");
  const { DownloadPage: StagingPage } = await import("./DownloadPage");
  renderIn(userAgent, undefined, StagingPage);
}

const STAGING = "https://github.com/ty2huang/moneymap/releases/download/staging";

test("only offers the staging server and app on staging", async () => {
  await renderStagingIn(LINUX);
  screen.getByRole("heading", { name: "Download MoneyMap Server (Staging)" });
  const files = screen
    .getAllByRole("link", { name: /^Download/ })
    .map((link) => link.getAttribute("href"));
  expect(files).toEqual([
    `${STAGING}/moneymap-server-staging-linux-amd64.deb`,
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

test("offers the staging app first on an Android phone", async () => {
  await renderStagingIn(PHONE);
  screen.getByRole("heading", { name: "Download MoneyMap Staging" });
  expect(mainDownload()).toBe(`${STAGING}/MoneyMap-Staging.apk`);
});

test("sends people on a phone to a computer, because the real app can’t be installed yet", () => {
  renderIn(PHONE);
  expect(mainDownload()).toBeUndefined();
  screen.getByText("Open this page on a Windows or Linux computer.");
  expect(screen.queryByText(/Android/)).toBeNull();
});

test.each([
  ["Windows PowerShell, as administrator", `irm ${LATEST}/install.ps1 | iex`],
  ["Linux", `curl -fsSL ${LATEST}/install.sh | sh`],
])("copies the whole command for %s", async (label, command) => {
  const writeText = vi.fn(async () => {});
  renderIn(PHONE, writeText);
  copyCommand(label);
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(command);
});

test("says so when the browser refuses to copy", async () => {
  renderIn(PHONE, () => Promise.reject(new Error("refused")));
  copyCommand("Linux");
  await screen.findByText(/couldn’t be copied/);
});
