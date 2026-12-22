import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
});

test("asks who’s using it the first time", async () => {
  const people = [
    { userId: "u_1", name: "Jordan Lee", role: "owner" },
    { userId: "u_2", name: "Sam Lee", role: "editor" },
  ];
  vi.stubGlobal("fetch", async () => Response.json(people));
  render(<App />);
  expect(await screen.findByRole("button", { name: "Sam Lee" })).toBeDefined();
});

test("says so when the server stays offline, and what to check", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<App />);
  expect(screen.getByText("Connecting to your home server…")).toBeDefined();
  await vi.advanceTimersByTimeAsync(61_000);
  vi.useRealTimers();
  expect(await screen.findByText("Your home server is offline")).toBeDefined();
});
