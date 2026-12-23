import { exports } from "cloudflare:workers";
import { handleApi } from "./api";
import { createAuth } from "./auth";
import { openDatabase } from "./db";
import { readServerId } from "./homeServer";

export { HomeServer } from "./homeServer";
export { PairingCode } from "./pairingCode";

const HOME_SERVERS = "/api/home-servers/";

async function connectHomeServer(request: Request, env: Env, id: string): Promise<Response> {
  if (!readServerId(id)) return new Response("Not found", { status: 404 });
  if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Open this as a WebSocket", { status: 426 });
  }
  const key = request.headers.get("CF-Connecting-IP") ?? "";
  if (!(await env.SERVER_CONNECTIONS.limit({ key })).success) {
    return new Response("Too many connections", { status: 429 });
  }
  return exports.HomeServer.getByName(id).fetch(request);
}

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith(HOME_SERVERS)) {
      return connectHomeServer(request, env, pathname.slice(HOME_SERVERS.length));
    }
    const db = openDatabase(env);
    const auth = createAuth(env, db);
    return pathname.startsWith("/api/auth/")
      ? auth.handler(request)
      : handleApi(request, env, db, auth);
  },
} satisfies ExportedHandler<Env>;
