import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { users } from "../cloud/api";
import { LandingPage } from "./LandingPage";

vi.mock("../cloud/api", () => ({ users: { getMe: vi.fn() } }));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.mocked(users.getMe).mockReset();
  vi.unstubAllGlobals();
});

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LandingPage />
    </QueryClientProvider>,
  );
}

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

test("leads to the downloads", () => {
  renderPage();
  const links = screen.getAllByRole("link", { name: "Downloads" });
  expect(links.map((link) => link.getAttribute("href"))).toEqual(Array(3).fill("/download/"));
});
