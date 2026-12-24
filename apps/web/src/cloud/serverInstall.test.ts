import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("offers the real server, and only on staging the staging one", async () => {
  expect((await import("./serverInstall")).SERVER.download).toBe("/download");
  vi.resetModules();
  vi.stubEnv("VITE_STAGING", "true");
  const { SERVER } = await import("./serverInstall");
  expect(SERVER.download).toMatch(/Staging-Setup\.exe$/);
  expect(SERVER.setupPage).toBe("http://localhost:47824");
});
