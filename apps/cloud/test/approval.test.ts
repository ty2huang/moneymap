import { create } from "@bufbuild/protobuf";
import {
  type DeviceStore,
  isSameKey,
  type KeptDevice,
  type Linked,
  PersonsDevices,
  type TrustedIdentity,
  type Unlinked,
} from "@moneymap/client/cloud/devices";
import {
  addDevice,
  CheckedIdentity,
  type DeviceKey,
  startIdentity,
} from "@moneymap/client/identity/identity";
import { DeviceKind, type GetDevicesResponse } from "@moneymap/contract/cloud";
import { IdentitySchema } from "@moneymap/contract/identity";
import { expect, test, vi } from "vitest";
import { type Api, apiFor, codeOf, type GoogleAccount, newDeviceKey, signIn } from "./helpers";

// The app's own code on both devices, with the real cloud in between.

class MemoryStore implements DeviceStore {
  kept: KeptDevice | null = null;
  get = async () => this.kept;
  make = async (): Promise<KeptDevice> => {
    this.kept = { key: await newDeviceKey(), trusted: null };
    return this.kept;
  };
  trust = async (_: string, key: DeviceKey, { id, newest }: TrustedIdentity) => {
    if (this.kept && isSameKey(this.kept.key.publicKey, key.publicKey))
      this.kept = { ...this.kept, trusted: { id, newest } };
  };
}

interface Device {
  api: Api;
  store: MemoryStore;
  own: PersonsDevices;
  userId: string;
  account: GoogleAccount;
}

async function deviceOf(account?: GoogleAccount, store = new MemoryStore()): Promise<Device> {
  const signedIn = await signIn("Sam Lee", account);
  const api = apiFor(signedIn.cookie);
  const userId = (await api.users.getMe({})).user?.id ?? "";
  const about = { userId, name: "Chrome on Windows", kind: DeviceKind.COMPUTER };
  const own = new PersonsDevices({ api: api.devices, store, ...about });
  return { api, store, own, userId, account: signedIn.account };
}

async function linked({ own }: Device): Promise<Linked> {
  const now = await own.look();
  if (now.is !== "linked") throw new Error("it isn't linked");
  return now;
}

async function unlinked({ own }: Device): Promise<Unlinked> {
  const now = await own.look();
  if (now.is !== "unlinked") throw new Error("it's linked");
  return now;
}

async function showCodes(device: Device) {
  const codes: string[] = [];
  const stop = new AbortController();
  const waiting = device.own.waitForApproval(await unlinked(device), {
    onChange: ({ code }) => void codes.push(code),
    untilInFront: async () => {},
    signal: stop.signal,
  });
  const approved = waiting.catch((error) => codeOf(Promise.reject(error)));
  return { codes, approved, stop: () => stop.abort(new Error("stopped")) };
}

const type = async (device: Device, code: string) => {
  const now = await linked(device);
  const [approval] = now.approvals;
  if (!approval) throw new Error("nothing to approve");
  return device.own.approve(approval.deviceKey, code, new AbortController().signal);
};

const other = (code = "") => (code === "123456" ? "123457" : "123456");

test("someone's first device is linked at once, and a second one with its code", async () => {
  const first = await deviceOf();
  expect((await linked(first)).devices).toHaveLength(1);
  const second = await deviceOf(first.account);
  const { codes, approved } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  expect(codes).toEqual([expect.stringMatching(/^\d{6}$/)]);
  expect(await type(first, codes[0] ?? "")).toBe("approved");
  expect(await approved).toBe("approved");

  const now = await linked(second);
  expect(now.devices).toHaveLength(2);
  expect(now.identity.id).toEqual((await linked(first)).identity.id);
});

test("a wrong code is said to be wrong, and five of them are too many", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const { codes, approved } = await showCodes(second);
  for (let i = 0; i < 5; i++) {
    await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
    expect(codes).toHaveLength(1);
    expect(await type(first, other(codes[0]))).toBe(i < 4 ? "wrong-code" : "over");
  }
  expect(await approved).toBe("too-many-wrong");
  expect((await second.own.look()).is).toBe("unlinked");
});

test("a device that signed in again is approved with its latest code", async () => {
  const first = await deviceOf();
  await linked(first);
  const before = await deviceOf(first.account);
  const left = await showCodes(before);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  // As if it ended before it could take its request back.
  vi.spyOn(before.api.devices, "withdrawApproval").mockRejectedValue(new Error("offline"));
  left.stop();
  await left.approved;
  const [old] = (await linked(first)).approvals;
  const { codes, approved } = await showCodes(await deviceOf(first.account, before.store));
  await expect.poll(async () => (await linked(first)).approvals[0]?.id).not.toBe(old?.id);
  expect((await linked(first)).approvals).toHaveLength(1);
  expect(await type(first, codes[0] ?? "")).toBe("approved");
  expect(await approved).toBe("approved");
});

test("a device that stops showing its code isn't asked about any more", async () => {
  const first = await deviceOf();
  await linked(first);
  const { stop, approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  stop();
  await approved;
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(0);
});

test("a right code isn't called wrong when the new device's page was left", async () => {
  const first = await deviceOf();
  await linked(first);
  const { codes, stop, approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const { answerApproval } = first.api.devices;
  vi.spyOn(first.api.devices, "answerApproval").mockImplementationOnce(async (request) => {
    stop();
    await approved;
    return answerApproval(request);
  });
  expect(await type(first, codes[0] ?? "")).toBe("over");
});

test("a code isn't tried on the next request of a device that left its page and came back", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const left = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const { answerApproval, getApproval, getDevices } = first.api.devices;
  const answers = vi.spyOn(first.api.devices, "answerApproval");
  answers.mockImplementationOnce(async (request) => {
    const answered = await answerApproval(request);
    left.stop();
    await left.approved;
    return answered;
  });
  let back: ReturnType<typeof showCodes> | undefined;
  vi.spyOn(first.api.devices, "getApproval").mockImplementation(async (request) => {
    // Once it's gone, the device comes back right after the next look.
    vi.spyOn(first.api.devices, "getDevices").mockImplementationOnce(async (asked) => {
      const found = await getDevices(asked);
      back ??= showCodes(second);
      await back;
      await expect.poll(async () => (await getDevices(asked)).approvals.length).toBe(1);
      return found;
    });
    return getApproval(request);
  });
  expect(await type(first, left.codes[0] ?? "")).toBe("over");
  expect(back).toBeDefined();
  expect(answers).toHaveBeenCalledTimes(1);
  (await back)?.stop();
});

const offline = () => new Error("offline");

test("a device is approved although the connection was lost for a moment", async () => {
  const first = await deviceOf();
  await linked(first);
  const { codes, approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const { devices } = first.api;
  vi.spyOn(devices, "getApproval").mockRejectedValueOnce(offline());
  const { changeDevices } = devices;
  vi.spyOn(devices, "changeDevices").mockImplementationOnce(async (request) => {
    const changed = await changeDevices(request);
    vi.spyOn(devices, "getDevices").mockRejectedValueOnce(offline());
    return changed;
  });
  expect(await type(first, codes[0] ?? "")).toBe("approved");
  expect(await approved).toBe("approved");
});

test("a device that waits for an approval that broke off can be approved again", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const { codes, approved } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const breakOff = new AbortController();
  const { confirmApproval } = second.api.devices;
  vi.spyOn(second.api.devices, "confirmApproval").mockImplementationOnce(async (request) => {
    breakOff.abort(offline());
    return confirmApproval(request);
  });
  const { key } = await unlinked(second);
  const [code = ""] = codes;
  await expect(first.own.approve(key.publicKey, code, breakOff.signal)).rejects.toThrow("offline");
  await expect
    .poll(async () => {
      const [{ id: approvalId = "" } = {}] = (await linked(first)).approvals;
      return (await first.api.devices.getApproval({ approvalId })).confirmation.length;
    })
    .toBeGreaterThan(0);
  expect(await type(first, code)).toBe("approved");
  expect(await approved).toBe("approved");
}, 40_000);

test("approving doesn't go on for long after it was ended", async () => {
  const first = await deviceOf();
  await linked(first);
  const { codes, stop } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const [approval] = (await linked(first)).approvals;
  const breakOff = new AbortController();
  vi.spyOn(first.api.devices, "changeDevices").mockImplementationOnce(async () => {
    vi.spyOn(first.api.devices, "getDevices").mockImplementation(
      (_, options) =>
        new Promise((_, reject) => {
          options?.signal?.addEventListener("abort", () => reject(options.signal?.reason));
        }),
    );
    breakOff.abort(offline());
    throw breakOff.signal.reason;
  });
  const { deviceKey = new Uint8Array() } = approval ?? {};
  await expect(first.own.approve(deviceKey, codes[0] ?? "", breakOff.signal)).rejects.toThrow(
    "offline",
  );
  stop();
}, 20_000);

test("a right code isn't called wrong when the new device sent its request twice", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const { askForApproval } = second.api.devices;
  vi.spyOn(second.api.devices, "askForApproval").mockImplementationOnce(async (request) => {
    await askForApproval(request);
    throw offline();
  });
  const { codes, approved } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  expect(await type(first, codes[0] ?? "")).toBe("approved");
  expect(await approved).toBe("approved");
});

test("a right code isn't called wrong when it's typed on two devices", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const added = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  await type(first, added.codes[0] ?? "");
  await added.approved;
  await linked(second);
  const { codes, approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const [code = ""] = codes;
  const { answerApproval } = first.api.devices;
  let other: Promise<string> | undefined;
  vi.spyOn(first.api.devices, "answerApproval").mockImplementationOnce(async (request) => {
    const answered = await answerApproval(request);
    other = type(second, code);
    return answered;
  });
  expect(await type(first, code)).toBe("approved");
  expect(await other).toBe("approved");
  expect(await approved).toBe("approved");
});

test("a late answer to an earlier key doesn't change what a new one trusts", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const { getApproval } = second.api.devices;
  let startAgain = async () => {};
  vi.spyOn(second.api.devices, "getApproval").mockImplementation(async (request) => {
    const found = await getApproval(request);
    if (found.answer.length) await startAgain();
    return found;
  });
  const waiting = await unlinked(second);
  const { codes, stop, approved } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  startAgain = async () => {
    stop();
    await second.own.startAgain(waiting);
  };
  await type(first, codes[0] ?? "").catch(() => {});
  await approved;
  expect((await linked(second)).identity.id).not.toEqual((await linked(first)).identity.id);
});

test("a device that asks again just after it was approved finds that out", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await deviceOf(first.account);
  const waiting = await unlinked(second);
  const { codes, stop } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  await type(first, codes[0] ?? "");
  stop();
  const again = second.own.waitForApproval(waiting, {
    onChange: () => {},
    untilInFront: async () => {},
    signal: new AbortController().signal,
  });
  expect(await again).toBe("approved");
  expect((await linked(first)).approvals).toEqual([]);
  expect((await linked(second)).devices).toHaveLength(2);
});

test("a device that's declined is signed out", async () => {
  const first = await deviceOf();
  await linked(first);
  const { approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const [approval] = (await linked(first)).approvals;
  if (approval) await first.own.decline(approval.deviceKey);
  expect(await approved).toBe("Unauthenticated");
});

test("declining a device says if another one approved it already", async () => {
  const first = await deviceOf();
  await linked(first);
  const { codes, approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const [approval] = (await linked(first)).approvals;
  await type(first, codes[0] ?? "");
  await approved;
  expect(await first.own.decline(approval?.deviceKey ?? new Uint8Array())).toBe("in");
});

test("a device is declined although the answer to that got lost", async () => {
  const first = await deviceOf();
  await linked(first);
  const { approved } = await showCodes(await deviceOf(first.account));
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  const [approval] = (await linked(first)).approvals;
  const { declineApproval } = first.api.devices;
  vi.spyOn(first.api.devices, "declineApproval").mockImplementationOnce(async (request) => {
    await declineApproval(request);
    throw new Error("offline");
  });
  expect(await first.own.decline(approval?.deviceKey ?? new Uint8Array())).toBe("out");
  expect(await approved).toBe("Unauthenticated");
});

test.each(["another", "itself"])(
  "a device removes %s although the answer got lost",
  async (which) => {
    const first = await deviceOf();
    await linked(first);
    const second = await deviceOf(first.account);
    const { codes, approved } = await showCodes(second);
    await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
    await type(first, codes[0] ?? "");
    await approved;
    const { key } = await linked(second);
    const by = which === "itself" ? second : first;
    const { changeDevices } = by.api.devices;
    const now = await linked(by);
    vi.spyOn(by.api.devices, "changeDevices").mockImplementationOnce(async (request) => {
      await changeDevices(request);
      throw new Error("offline");
    });
    const { identity } = await by.own.remove(now, key.publicKey);
    expect(identity.has(key.publicKey)).toBe(false);
    expect((await linked(first)).devices).toHaveLength(1);
  },
);

test("a removed device comes back with another key", async () => {
  const first = await deviceOf();
  await linked(first);
  const second = await approveSecond(first);
  const { key } = await linked(second);
  await first.own.remove(await linked(first), key.publicKey);
  expect(await codeOf(second.own.look())).toBe("Unauthenticated");
  expect((await linked(first)).devices).toHaveLength(1);

  const again = await deviceOf(first.account, second.store);
  expect((await unlinked(again)).key.publicKey).not.toEqual(key.publicKey);
});

test("two devices can change the list at the same time", async () => {
  const first = await deviceOf();
  const before = await linked(first);
  const second = await approveSecond(first);
  // It still has the list from before the second device was on it.
  await first.own.remove(before, (await linked(second)).key.publicKey);
  expect((await linked(first)).devices).toHaveLength(1);
});

test("someone who lost their devices starts again", async () => {
  const lost = await deviceOf();
  const { identity } = await linked(lost);
  const next = await deviceOf(lost.account);
  await next.own.startAgain(await unlinked(next));
  expect((await linked(next)).identity.id).not.toEqual(identity.id);
  expect((await linked(lost)).newerIdentityAt).toBeDefined();
  await lost.own.keepIdentity();
  expect((await linked(lost)).newerIdentityAt).toBeUndefined();
  expect(await codeOf(next.own.look())).toBe("Unauthenticated");
});

test("someone who started again without having to brings their devices back together", async () => {
  const first = await deviceOf();
  const { identity } = await linked(first);
  const second = await deviceOf(first.account);
  await second.own.startAgain(await unlinked(second));
  await first.own.keepIdentity();

  const again = await deviceOf(first.account, second.store);
  const replaced = await linked(again);
  expect(replaced).toMatchObject({ isReplaced: true, newerIdentityAt: expect.anything() });
  await again.own.leaveIdentity(replaced);
  const { codes, approved } = await showCodes(again);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  expect(await type(first, codes[0] ?? "")).toBe("approved");
  expect(await approved).toBe("approved");
  expect((await linked(again)).identity.id).toEqual(identity.id);
  expect((await linked(again)).devices).toHaveLength(2);
});

test("someone who doesn't have the code can't get a new device on their own list", async () => {
  const first = await deviceOf();
  await linked(first);
  const thief = await deviceOf(first.account);
  await thief.own.startAgain(await unlinked(thief));
  const second = await deviceOf(first.account);
  const { codes, approved } = await showCodes(second);
  for (let i = 0; i < 5; i++) {
    await expect.poll(async () => (await linked(thief)).approvals.length).toBe(1);
    const [approval] = (await linked(thief)).approvals;
    if (!approval) throw new Error("nothing to approve");
    expect(await type(thief, other(codes[0]))).toBe(i < 4 ? "wrong-code" : "over");
    const { key, identity } = await linked(thief);
    const statement = await addDevice(key, identity, approval.deviceKey);
    const change = { statement, approvalId: approval.id };
    expect(await codeOf(thief.api.devices.changeDevices(change))).toBe("NotFound");
  }
  expect(await approved).toBe("too-many-wrong");
  await first.own.keepIdentity();
  const again = await deviceOf(first.account, second.store);
  const { codes: next, approved: approvedNow } = await showCodes(again);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  expect(await type(first, next[0] ?? "")).toBe("approved");
  expect(await approvedNow).toBe("approved");
});

test("an identity that was kept without the answer getting here counts as kept", async () => {
  const lost = await deviceOf();
  await linked(lost);
  const next = await deviceOf(lost.account);
  await next.own.startAgain(await unlinked(next));
  const { keepIdentity } = lost.api.devices;
  const cutOff = vi.spyOn(lost.api.devices, "keepIdentity").mockRejectedValue(new Error("offline"));
  await expect(lost.own.keepIdentity()).rejects.toThrow("offline");
  cutOff.mockImplementation(async (request) => {
    await keepIdentity(request);
    throw new Error("offline");
  });
  await lost.own.keepIdentity();
  expect((await linked(lost)).newerIdentityAt).toBeUndefined();
});

test("a page that's still open for one person leaves the next one's devices alone", async () => {
  const sam = await deviceOf();
  await linked(sam);
  const kept = sam.store.kept;
  const { api: alex } = await deviceOf(undefined, new MemoryStore());
  const { userId, store } = sam;
  const about = { userId, name: "Chrome on Windows", kind: DeviceKind.COMPUTER };
  const page = new PersonsDevices({ api: alex.devices, store, ...about });
  expect(await codeOf(page.look())).toBe("Unauthenticated");
  expect(await codeOf(page.keepIdentity())).toBe("Unauthenticated");
  expect(store.kept).toEqual(kept);
  const { publicKey: deviceKey } = await newDeviceKey();
  expect((await alex.devices.getDevices({ deviceKey })).identity).toBeUndefined();
});

test("two tabs that open for the first time start one identity", async () => {
  const { api, store, own, userId } = await deviceOf();
  const about = { userId, name: "Chrome on Windows", kind: DeviceKind.COMPUTER };
  await store.make();
  const tab = new PersonsDevices({ api: api.devices, store, ...about });
  const [one, two] = await Promise.all([own.look(), tab.look()]);
  expect([one.is, two.is]).toEqual(["linked", "linked"]);
  expect(await linked({ own } as Device)).toMatchObject({ devices: [{}] });
});

const approveSecond = async (first: Device) => {
  await linked(first);
  const second = await deviceOf(first.account);
  const { codes, approved } = await showCodes(second);
  await expect.poll(async () => (await linked(first)).approvals.length).toBe(1);
  await type(first, codes[0] ?? "");
  await approved;
  return second;
};

const answering = (device: Device, change: (answer: GetDevicesResponse) => void) =>
  new PersonsDevices({
    api: {
      ...device.api.devices,
      getDevices: async (request) => {
        const answer = await device.api.devices.getDevices(request);
        change(answer);
        return answer;
      },
    },
    store: device.store,
    userId: device.userId,
    name: "Chrome on Windows",
    kind: DeviceKind.COMPUTER,
  });

test("a device that the cloud added isn't believed", async () => {
  const sam = await deviceOf();
  const { key, identity } = await linked(sam);
  const spy = await newDeviceKey();
  const added = await addDevice({ ...spy, publicKey: key.publicKey }, identity, spy.publicKey);
  const fooled = answering(sam, (answer) => answer.identity?.statements.push(added));
  await expect(fooled.look()).rejects.toThrow("wrong signature");
});

test("an identity that the cloud made up isn't believed", async () => {
  const sam = await deviceOf();
  const { key } = await linked(sam);
  const spy = await newDeviceKey();
  const start = await startIdentity(spy);
  const made = new CheckedIdentity(create(IdentitySchema, { statements: [start] }));
  const { message } = made.with(await addDevice(spy, made, key.publicKey));
  const fooled = answering(sam, (answer) => {
    answer.identity = message;
  });
  await expect(fooled.look()).rejects.toThrow("isn't the one this device knows");
  expect((await linked(sam)).key.publicKey).toEqual(key.publicKey);
});

test("the cloud can't hide that a device was removed", async () => {
  const first = await deviceOf();
  const second = await approveSecond(first);
  const before = await linked(first);
  const { key } = await linked(second);
  const { identity } = await first.own.remove(before, key.publicKey);
  expect(identity.has(key.publicKey)).toBe(false);
  const fooled = answering(first, (answer) => {
    answer.identity = before.identity.message;
  });
  await expect(fooled.look()).rejects.toThrow("isn't the one this device knows");
  await linked(first);
});
