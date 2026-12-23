import react from "@vitejs/plugin-react";
import type { ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

const homeServer = "http://127.0.0.1:47822";
const cloud = "http://127.0.0.1:5174";

const proxies: Record<string, Record<string, string | ProxyOptions>> = {
  local: { "/healthz": homeServer, "/api": homeServer, "/ws": { target: homeServer, ws: true } },
  cloud: { "/api": { target: cloud, ws: true } },
};

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  build: { rolldownOptions: { input: ["index.html", "download/index.html"] } },
  server: {
    // Google only sends people back to the exact address it was given.
    strictPort: mode === "cloud",
    proxy: proxies[mode] ?? {},
  },
  test: { environment: "jsdom" },
}));
