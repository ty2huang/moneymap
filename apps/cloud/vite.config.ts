import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [cloudflare()],
  // Everything in it is served as is, next to the API.
  publicDir: "../web/dist",
  server: { port: 5174, strictPort: true },
});
