import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  // The type check writes the types too, and can run at the same time as a build. It would find an empty file while the
  // build replaces them.
  plugins: [cloudflare({ types: { generate: command === "serve" } })],
  // Everything in it is served as is, next to the API.
  publicDir: "../web/dist",
  server: { port: 5174, strictPort: true },
}));
