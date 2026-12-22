import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("shows the server's version once connected", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ version: "1.2.3" }));
  render(<App />);
  expect(await screen.findByText("Connected to MoneyMap Server 1.2.3")).toBeDefined();
});

test("says so when the server can't be reached", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  render(<App />);
  expect(await screen.findByText("Home server offline")).toBeDefined();
});
