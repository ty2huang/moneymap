import { readFile } from "node:fs/promises";
import react from "@vitejs/plugin-react";
import type { Plugin, ProxyOptions } from "vite";
import { defineConfig } from "vitest/config";

const homeServer = "http://127.0.0.1:47822";
const cloud = "http://127.0.0.1:5174";

const proxies: Record<string, Record<string, string | ProxyOptions>> = {
  home: { "/healthz": homeServer, "/api": homeServer, "/ws": { target: homeServer, ws: true } },
  cloud: { "/api": { target: cloud, ws: true } },
};

// A home computer only serves the app, without the landing and download pages.
const appAtRoot: Plugin = {
  name: "app-at-root",
  transformIndexHtml: { order: "pre", handler: () => readFile("app/index.html", "utf8") },
};

// Cloudflare follows this file online, and nothing does in development.
const followRedirects: Plugin = {
  name: "follow-redirects",
  async configureServer({ middlewares }) {
    const text = await readFile("public/_redirects", "utf8");
    const rules = [...text.matchAll(/^(\/\S*) (\S+) (\d+)$/gm)].map(
      ([, from = "", to = "", code]) => ({
        matches: (path: string) =>
          from.endsWith("*") ? path.startsWith(from.slice(0, -1)) : path === from,
        to,
        isRedirect: code !== "200",
      }),
    );
    middlewares.use((request, response, next) => {
      const path = request.url?.split("?")[0] ?? "";
      const rule = rules.find(({ matches }) => matches(path));
      if (rule?.isRedirect) {
        response.writeHead(302, { Location: rule.to }).end();
        return;
      }
      if (rule) request.url = rule.to;
      next();
    });
  },
};

export default defineConfig(({ mode }) => ({
  plugins: [react(), mode === "home" ? appAtRoot : followRedirects],
  build: {
    rolldownOptions: {
      input:
        mode === "home" ? ["index.html"] : ["index.html", "app/index.html", "download/index.html"],
    },
  },
  server: {
    // Google only sends people back to the exact address it was given.
    strictPort: mode === "cloud",
    proxy: proxies[mode] ?? {},
  },
  test: { environment: "jsdom" },
}));
