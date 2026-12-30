import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { users } from "../cloud/api";
import { Toasts } from "../ui/toast";
import { LandingPage } from "./LandingPage";

vi.mock("../cloud/api", () => ({ users: { getMe: vi.fn() } }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.mocked(users.getMe).mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function renderPage(Page = LandingPage) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
      <Toasts />
    </QueryClientProvider>,
  );
}

const LATEST = "https://github.com/ty2huang/moneymap/releases/latest/download";
const STAGING = "https://github.com/ty2huang/moneymap/releases/download/staging";

const downloads = () =>
  screen.getAllByRole("link", { name: /^Download for/ }).map((link) => link.getAttribute("href"));

const accountLinks = () =>
  within(screen.getByRole("banner"))
    .getAllByRole("link")
    .filter((link) => link.getAttribute("href") === "/app/")
    .map((link) => link.textContent?.trim());

test("offers to log in or start until the cloud knows the person", async () => {
  vi.mocked(users.getMe).mockResolvedValue({ user: { id: "sam" } } as never);
  renderPage();
  expect(accountLinks()).toEqual(["Log in", "Start free"]);
  await screen.findByRole("link", { name: "Dashboard" });
  expect(accountLinks()).toEqual(["Dashboard"]);
  expect(screen.getByRole("link", { name: "Open your dashboard" }).getAttribute("href")).toBe(
    "/app/",
  );
});

test("offers the dashboard right away to someone who was signed in the last time", () => {
  localStorage.setItem("moneymap.wasSignedIn", "true");
  vi.mocked(users.getMe).mockReturnValue(new Promise(() => {}));
  renderPage();
  expect(accountLinks()).toEqual(["Dashboard"]);
});

test("works when the browser allows no storage", async () => {
  vi.stubGlobal("localStorage", {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
    clear() {},
  });
  vi.mocked(users.getMe).mockResolvedValue({ user: { id: "sam" } } as never);
  renderPage();
  await screen.findByRole("link", { name: "Dashboard" });
});

// A pull request that changes only this page isn't checked against the files of a release.
test("links to the newest release for each computer, and to the phone app", () => {
  renderPage();
  expect(downloads()).toEqual([
    `${LATEST}/MoneyMap-Server-Setup.exe`,
    `${LATEST}/moneymap-server-linux-amd64.deb`,
    `${LATEST}/moneymap-server-linux-arm64.deb`,
    "https://github.com/ty2huang/moneymap/releases/download/android/MoneyMap.apk",
  ]);
});

test("only offers the staging server and app on staging", async () => {
  vi.resetModules();
  vi.stubEnv("VITE_STAGING", "true");
  const { LandingPage: StagingPage } = await import("./LandingPage");
  renderPage(StagingPage);
  screen.getByRole("heading", { name: "MoneyMap Server (Staging), for the computer at home" });
  screen.getByRole("heading", { name: "MoneyMap Staging, for your phone" });
  expect(downloads()).toEqual([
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

function copyCommand(label: string, writeText: (text: string) => Promise<void>) {
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  renderPage();
  fireEvent.click(
    screen.getByRole("button", { name: `Copy the command for ${label}`, hidden: true }),
  );
}

test.each([
  ["Windows PowerShell, as administrator", `irm ${LATEST}/install.ps1 | iex`],
  ["Linux", `curl -fsSL ${LATEST}/install.sh | sh`],
])("copies the whole command for %s", async (label, command) => {
  const writeText = vi.fn(async () => {});
  copyCommand(label, writeText);
  await screen.findByText("Copied");
  expect(writeText).toHaveBeenCalledWith(command);
});

test("says so when the browser refuses to copy", async () => {
  copyCommand("Linux", () => Promise.reject(new Error("refused")));
  await screen.findByText(/couldn’t be copied/);
});
