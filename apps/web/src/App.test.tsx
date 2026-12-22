import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { App } from "./App";

function renderApp() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test("shows the server's version once connected", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ version: "1.2.3" }));
  renderApp();
  expect(await screen.findByText("Connected to MoneyMap Server 1.2.3")).toBeDefined();
});

test("says so when the server can't be reached", async () => {
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  renderApp();
  expect(await screen.findByText("Home server offline")).toBeDefined();
});
