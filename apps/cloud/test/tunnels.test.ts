import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { assignTunnel, removeTunnel } from "../src/tunnels";
import { connectedComputer } from "./helpers";

const settings = { domain: "example.com", accountId: "acc", zoneId: "zone", apiToken: "secret" };
const API = "https://api.cloudflare.com/client/v4";

// As much of Cloudflare's API as this uses.
class FakeCloudflare {
  tunnels = new Map<string, Record<string, unknown>>();
  records = new Map<string, Record<string, unknown>>();
  failsOn = "";

  answer = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    expect(request.headers.get("Authorization")).toBe("Bearer secret");
    const { pathname, searchParams } = new URL(request.url);
    const path = `${request.method} ${pathname.slice(new URL(API).pathname.length)}`;
    if (this.failsOn && path.startsWith(this.failsOn)) {
      return Response.json({ success: false, errors: [{ message: "try later" }], result: null });
    }
    const named = (items: Map<string, Record<string, unknown>>) =>
      [...items.values()].filter(({ name }) => name === searchParams.get("name"));
    const add = async (items: Map<string, Record<string, unknown>>, id: string) => {
      const item = { id, ...((await request.json()) as object) };
      items.set(id, item);
      return item;
    };
    const ok = (result: unknown) => Response.json({ success: true, errors: [], result });
    switch (path) {
      case "GET /accounts/acc/cfd_tunnel":
        return ok(named(this.tunnels));
      case "POST /accounts/acc/cfd_tunnel":
        return ok(await add(this.tunnels, `t${this.tunnels.size + 1}`));
      case "GET /accounts/acc/cfd_tunnel/t1/token":
        return ok("t1-token");
      case "GET /zones/zone/dns_records":
        return ok(named(this.records));
      case "POST /zones/zone/dns_records":
        return ok(await add(this.records, "r1"));
      case "PUT /zones/zone/dns_records/r1":
        return ok(await add(this.records, "r1"));
      case "DELETE /accounts/acc/cfd_tunnel/t1":
        return ok(this.tunnels.delete("t1"));
      case "DELETE /zones/zone/dns_records/r1":
        return ok(this.records.delete("r1"));
    }
    throw new Error(`unexpected call: ${path}`);
  };
}

let cloudflare: FakeCloudflare;
beforeEach(() => {
  cloudflare = new FakeCloudflare();
  vi.spyOn(globalThis, "fetch").mockImplementation(cloudflare.answer);
});
afterEach(() => vi.restoreAllMocks());

test("makes one tunnel for a household, even if the first try stops halfway", async () => {
  cloudflare.failsOn = "POST /zones";
  await expect(assignTunnel(settings, "h1")).rejects.toThrow("try later");
  cloudflare.failsOn = "";
  const expected = { hostname: "home-h1.example.com", token: "t1-token" };
  expect(await assignTunnel(settings, "h1")).toEqual(expected);
  expect(await assignTunnel(settings, "h1")).toEqual(expected);

  expect([...cloudflare.tunnels.values()]).toEqual([
    { id: "t1", name: "moneymap-h1", config_src: "local" },
  ]);
  expect([...cloudflare.records.values()]).toEqual([
    {
      id: "r1",
      type: "CNAME",
      name: "home-h1.example.com",
      content: "t1.cfargotunnel.com",
      proxied: true,
    },
  ]);
});

test("removes a household's tunnel, even if the first try stops halfway", async () => {
  await assignTunnel(settings, "h1");
  cloudflare.failsOn = "DELETE /accounts";
  await expect(removeTunnel(settings, "h1")).rejects.toThrow("try later");
  cloudflare.failsOn = "";
  await removeTunnel(settings, "h1");
  await removeTunnel(settings, "h1");
  expect(cloudflare.tunnels.size + cloudflare.records.size).toBe(0);
});

async function pairedWithTunnels() {
  const computer = await connectedComputer();
  const server = exports.HomeServer.getByName(computer.id);
  await runInDurableObject(server, (instance) => {
    const inside = instance as unknown as { env: Env };
    inside.env = { ...inside.env, TUNNELS: JSON.stringify(settings) };
  });
  const pair = async () => {
    const id = crypto.randomUUID();
    await server.reserve({ id, currency: "CAD", timeZone: "America/Toronto" });
    await server.confirm(id);
    return id;
  };
  return { computer, server, id: await pair(), pair };
}

test("gives a paired home server its tunnel", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  expect((await computer.next("assignment")).tunnel).toBeUndefined();
  await runDurableObjectAlarm(server);
  expect((await computer.next("assignment")).tunnel).toMatchObject({
    hostname: `home-${id}.example.com`,
    token: "t1-token",
  });

  // As after a deploy that turns tunnels off and replaces the key that signs access tokens.
  const newKey = crypto.getRandomValues(new Uint8Array(32));
  await runInDurableObject(server, (instance) => {
    const inside = instance as unknown as { env: Env };
    const x = newKey.toBase64({ alphabet: "base64url", omitPadding: true });
    const keys = [{ x }, ...JSON.parse(inside.env.ACCESS_TOKEN_KEYS)];
    inside.env = { ...inside.env, TUNNELS: "off", ACCESS_TOKEN_KEYS: JSON.stringify(keys) };
  });
  await server.confirm(id);
  const { tokenKeys, tunnel } = await computer.next("assignment");
  expect(tokenKeys).toHaveLength(2);
  expect(tokenKeys[0]).toEqual(newKey);
  expect(tunnel).toBeUndefined();
});

test("removes the tunnel of a deleted household", async () => {
  const { server, id } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  expect(cloudflare.tunnels.size).toBe(1);
  await server.release(id);
  await runDurableObjectAlarm(server);
  expect(cloudflare.tunnels.size).toBe(0);
});

test.each(["", "POST /zones"])(
  "leaves no tunnel if the household is deleted while it’s made, failing on '%s'",
  async (failsOn) => {
    const { computer, server, id } = await pairedWithTunnels();
    cloudflare.failsOn = failsOn;
    vi.mocked(fetch).mockImplementation(async (input, init) => {
      const answer = await cloudflare.answer(input, init);
      if (new Request(input, init).method === "POST") {
        await exports.HomeServer.getByName(computer.id).release(id);
      }
      return answer;
    });
    await runDurableObjectAlarm(server);
    cloudflare.failsOn = "";
    await runDurableObjectAlarm(server);
    expect(cloudflare.tunnels.size + cloudflare.records.size).toBe(0);
    expect((await server.info()).address).toBe("");
  },
);

test("a tunnel that can’t be removed doesn’t keep the next household from getting one", async () => {
  const { server, id, pair } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  await server.release(id);
  const next = await pair();
  cloudflare.failsOn = "DELETE /zones";
  await runDurableObjectAlarm(server);
  const hostnames = () => [...cloudflare.records.values()].map(({ name }) => name);
  expect(hostnames()).toContain(`home-${next}.example.com`);
  cloudflare.failsOn = "";
  await runDurableObjectAlarm(server);
  expect(hostnames()).toEqual([`home-${next}.example.com`]);
});

test("a household that was deleted before it was confirmed can’t be confirmed later", async () => {
  const computer = await connectedComputer();
  const server = exports.HomeServer.getByName(computer.id);
  const id = crypto.randomUUID();
  await server.reserve({ id, currency: "CAD", timeZone: "America/Toronto" });
  await server.release(id);
  expect(await server.confirm(id)).toBe(false);
});
