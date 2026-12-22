import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const homeServer = "http://127.0.0.1:47821";

export default defineConfig({
  plugins: [react()],
  server: {
    // In development, MoneyMap Server runs beside Vite and is reached through it.
    proxy: {
      "/healthz": homeServer,
      "/api": homeServer,
      "/ws": { target: homeServer, ws: true },
    },
  },
  test: { environment: "jsdom" },
});
