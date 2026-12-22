import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const homeServer = "http://127.0.0.1:47822";

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      "/healthz": homeServer,
      "/api": homeServer,
      "/ws": { target: homeServer, ws: true },
    },
  },
  test: { environment: "jsdom" },
});
