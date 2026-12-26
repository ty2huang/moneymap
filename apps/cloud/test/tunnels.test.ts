import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { exports } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { assignTunnel, removeTunnel } from "../src/tunnels";
import { connectedComputer, NOTHING, savedAbout } from "./helpers";

const settings = { domain: "example.com", accountId: "acc", zoneId: "zone", apiToken: "secret" };
const API = "https://api.cloudflare.com/client/v4";

// As much of Cloudflare's API as this uses.
class FakeCloudflare {
  tunnels = new Map<string, Record<string, unknown>>();
  records = new Map<string, Record<string, unknown>>();
  failsOn = "";
  #made = 0;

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
    const [, tokenOf] = /^GET \/accounts\/acc\/cfd_tunnel\/(\w+)\/token$/.exec(path) ?? [];
    if (tokenOf) return ok(`${tokenOf}-token`);
    const [, removed] = /^DELETE \/accounts\/acc\/cfd_tunnel\/(\w+)$/.exec(path) ?? [];
    if (removed) return ok(this.tunnels.delete(removed));
    switch (path) {
      case "GET /accounts/acc/cfd_tunnel":
        return ok(named(this.tunnels));
      case "POST /accounts/acc/cfd_tunnel":
        return ok(await add(this.tunnels, `t${++this.#made}`));
      case "GET /zones/zone/dns_records":
        return ok(named(this.records));
      case "POST /zones/zone/dns_records":
        return ok(await add(this.records, "r1"));
      case "PUT /zones/zone/dns_records/r1":
        return ok(await add(this.records, "r1"));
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

type Server = ReturnType<typeof exports.HomeServer.getByName>;
const changeEnv = (server: Server, change: (env: Env) => Partial<Env>) =>
  runInDurableObject(server, (instance) => {
    const inside = instance as unknown as { env: Env };
    inside.env = { ...inside.env, ...change(inside.env) };
  });

async function withTunnels() {
  const computer = await connectedComputer();
  const server = exports.HomeServer.getByName(computer.id);
  await changeEnv(server, () => ({ TUNNELS: JSON.stringify(settings) }));
  return { computer, server };
}

// As in a deploy that replaces the key that signs access tokens.
async function replaceKey(server: Server) {
  const newKey = crypto.getRandomValues(new Uint8Array(32));
  const x = newKey.toBase64({ alphabet: "base64url", omitPadding: true });
  await changeEnv(server, ({ ACCESS_TOKEN_KEYS }) => ({
    ACCESS_TOKEN_KEYS: JSON.stringify([{ x }, ...JSON.parse(ACCESS_TOKEN_KEYS)]),
  }));
  return newKey;
}

async function pairedWithTunnels() {
  const { computer, server } = await withTunnels();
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

  const newKey = await replaceKey(server);
  await changeEnv(server, () => ({ TUNNELS: "off" }));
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

test("a computer is only erased once its household's tunnel is removed", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  computer.disconnect();
  await expect.poll(async () => (await server.info()).isOnline).toBe(false);
  cloudflare.failsOn = "DELETE /zones";
  await server.release(id);
  await runDurableObjectAlarm(server);
  expect((await savedAbout(computer)).keys).toContain("unusedTunnels");
  cloudflare.failsOn = "";
  await runDurableObjectAlarm(server);
  expect(cloudflare.tunnels.size).toBe(0);
  expect(await savedAbout(computer)).toEqual(NOTHING);
});

test.each(["", "POST /zones"])(
  "a tunnel that's left over while tunnels are off is removed once they're on, after failing on '%s'",
  async (failsOn) => {
    const { computer, server, id } = await pairedWithTunnels();
    cloudflare.failsOn = failsOn;
    await runDurableObjectAlarm(server);
    cloudflare.failsOn = "";
    expect(cloudflare.tunnels.size).toBe(1);
    computer.disconnect();
    await expect.poll(async () => (await server.info()).isOnline).toBe(false);
    await changeEnv(server, () => ({ TUNNELS: "off" }));
    await server.release(id);
    await runDurableObjectAlarm(server);
    expect(cloudflare.tunnels.size).toBe(1);
    await changeEnv(server, () => ({ TUNNELS: JSON.stringify(settings) }));
    expect(await runDurableObjectAlarm(server)).toBe(true);
    expect(cloudflare.tunnels.size + cloudflare.records.size).toBe(0);
    expect(await savedAbout(computer)).toEqual(NOTHING);
  },
);

test.each(["", "POST /zones"])(
  "a tunnel from before mayHaveTunnel was saved is removed too, after failing on '%s'",
  async (failsOn) => {
    const { computer, server, id } = await pairedWithTunnels();
    cloudflare.failsOn = failsOn;
    await runDurableObjectAlarm(server);
    cloudflare.failsOn = "";
    expect(cloudflare.tunnels.size).toBe(1);
    await runInDurableObject(server, (_, { storage }) => storage.kv.delete("mayHaveTunnel"));
    expect((await server.leftFor(id)).mayHaveTunnel).toBe(true);
    await server.release(id);
    await runDurableObjectAlarm(server);
    expect(cloudflare.tunnels.size).toBe(0);
    computer.disconnect();
    await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);
  },
);

test("a removal that nothing retries any more is retried once the computer disconnects", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  await changeEnv(server, () => ({ TUNNELS: "off" }));
  await server.release(id);
  await runInDurableObject(server, (_, { storage }) => storage.deleteAlarm());
  await changeEnv(server, () => ({ TUNNELS: JSON.stringify(settings) }));
  computer.disconnect();
  await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);
  expect(cloudflare.tunnels.size).toBe(0);
});

test("the tunnel of a household that moved while tunnels were off is removed with the household", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  await changeEnv(server, () => ({ TUNNELS: "off" }));
  const next = await connectedComputer();
  const nextServer = exports.HomeServer.getByName(next.id);
  const move = { id: crypto.randomUUID(), label: "Attic PC" };
  const household = await server.startMovingOut(id, { ...move, to: next.id });
  if (!household) throw new Error("the move didn’t start");
  await nextServer.startMovingIn({ ...move, household, from: computer.id, isReady: true });
  await expect.poll(async () => (await server.info()).isPaired).toBe(false);
  await expect.poll(async () => (await nextServer.info()).movingIn).toBeUndefined();
  computer.disconnect();
  await expect.poll(() => savedAbout(computer)).toEqual(NOTHING);
  expect(cloudflare.tunnels.size).toBe(1);

  await nextServer.release(id);
  await changeEnv(nextServer, () => ({ TUNNELS: JSON.stringify(settings) }));
  while (await runDurableObjectAlarm(nextServer));
  expect(cloudflare.tunnels.size + cloudflare.records.size).toBe(0);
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

test("a household that moves gets a new tunnel, which the old computer can’t use", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  await runDurableObjectAlarm(server);
  const next = await withTunnels();
  const move = { id: crypto.randomUUID(), label: "Attic PC" };
  const household = await server.startMovingOut(id, { ...move, to: next.computer.id });
  if (!household) throw new Error("the move didn’t start");
  await next.server.startMovingIn({ ...move, household, from: computer.id, isReady: true });
  while (await runDurableObjectAlarm(next.server));
  expect([...cloudflare.tunnels.keys()]).toEqual(["t2"]);
  await next.computer.next("assignment");
  expect((await next.computer.next("assignment")).tunnel).toBeUndefined();
  expect((await next.computer.next("assignment")).tunnel?.token).toBe("t2-token");
});

test("a server hears of a new key before another one copies its records", async () => {
  const { computer, server, id } = await pairedWithTunnels();
  await computer.next("assignment");
  await runDurableObjectAlarm(server);
  expect((await computer.next("assignment")).tunnel).toBeDefined();
  const moveId = crypto.randomUUID();
  await server.startMovingOut(id, { id: moveId, to: "another", label: "Attic PC" });
  await computer.next("assignment");
  const newKey = await replaceKey(server);
  expect(await server.sourceFor(moveId)).not.toBeNull();
  expect((await computer.next("assignment")).tokenKeys[0]).toEqual(newKey);
});
