import { type Client, Code, ConnectError } from "@connectrpc/connect";
import type {
  DeviceApproval,
  DeviceKind,
  DeviceService,
  GetApprovalResponse,
  GetDevicesResponse,
} from "@moneymap/contract/cloud";
import { equalBytes } from "@noble/curves/utils.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, randomBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { answer, type Context, confirmationOf, type Started, start } from "../identity/cpace";
import {
  addDevice,
  CheckedIdentity,
  type DeviceKey,
  removeDevice,
  signSession,
  startIdentity,
} from "../identity/identity";
import { sleep } from "../lib/sleep";
import { codeOf, PATIENT_RETRIES } from "./calls";

// The identity that a device started or was approved for. The cloud could name another one, with devices on it that aren't
// the person's.
export interface TrustedIdentity {
  id: Uint8Array;
  // CheckedIdentity.newest when this device last saw it. The cloud could leave out what came since, such as that a device
  // was removed.
  newest: Uint8Array;
}

// What a device keeps for each person who signs in on it.
export interface KeptDevice {
  key: DeviceKey;
  trusted: TrustedIdentity | null;
}

// Trying again only helps once the person has changed something, such as leaving a private window.
export class StorageFailed extends Error {}

// Its functions throw StorageFailed.
export interface DeviceStore {
  get: (userId: string) => Promise<KeptDevice | null>;
  // Replaces the key, unless another tab did since it was `replaces`. Gives the one that's kept.
  make: (userId: string, replaces: DeviceKey | null) => Promise<KeptDevice>;
  // Does nothing if another key is kept by now.
  trust: (userId: string, key: DeviceKey, identity: TrustedIdentity) => Promise<void>;
}

export interface LinkedDevice {
  key: DeviceKey;
  identity: CheckedIdentity;
}

export interface Linked
  extends LinkedDevice,
    Pick<
      GetDevicesResponse,
      | "devices"
      | "approvals"
      | "newerIdentityAt"
      | "newerIdentityHouseholds"
      | "ownIdentityHouseholds"
      | "isReplaced"
    > {
  is: "linked";
  // Whether it wasn't until now, so that the cloud's earlier answers are out of date.
  isNew: boolean;
}

export interface Unlinked {
  is: "unlinked";
  key: DeviceKey;
  // The id of the person's identity.
  replaces: Uint8Array;
  sessionId: string;
}

export const CODE_LENGTH = 6;
export const POLL_MS = 1000;
// The cloud forgets requests after 10 minutes.
const CODE_LASTS_MS = 9 * 60_000;
// Each one could be the cloud guessing.
const WRONG_CODES = 5;
const RETRY_MS = 3000;
// How long one of the devices waits for the other's next step, before it's assumed to be gone.
export const OTHER_DEVICE_MS = 20_000;
// A new device asks again about a second after its last request is over.
const NEXT_REQUEST_MS = 5000;
const MAX_TRIES = 4;
// How long to look for whether a change worked after all.
const CHECK_WITHIN_MS = 10_000;
// How long approving a device can take: until its next request, and then for its answer.
export const APPROVES_WITHIN_MS = 60_000;

// For telling keys apart, such as in a list.
export const keyId = (key: Uint8Array) => bytesToHex(key);
export const isSameKey = (a: Uint8Array, b: Uint8Array) => keyId(a) === keyId(b);

function newCode(): string {
  // Numbers from here on would make some codes likelier than others.
  const end = 4_294_000_000;
  let number: number;
  do number = new DataView(randomBytes(4).buffer).getUint32(0);
  while (number >= end);
  return String(number % 10 ** CODE_LENGTH).padStart(CODE_LENGTH, "0");
}

const contextFor = (newDevice: Uint8Array): Context => ({
  starter: "new",
  answerer: "linked",
  about: concatBytes(utf8ToBytes("moneymap-approve\n"), newDevice),
});

export interface Approving {
  code: string;
  // While the cloud can't be reached.
  isLate: boolean;
}

interface Waiting {
  onChange: (now: Approving) => void;
  // Waits until the person can see the code, so that a page that was left open doesn't go on asking.
  untilInFront: (signal: AbortSignal) => Promise<void>;
  signal: AbortSignal;
}

interface Options {
  api: Client<typeof DeviceService>;
  store: DeviceStore;
  userId: string;
  // Such as "Chrome on Windows".
  name: string;
  kind: DeviceKind;
}

type Approved = "approved" | "wrong-code" | "over" | "no-answer";

// This device, and the others of the person who's signed in on it.
export class PersonsDevices {
  readonly #options: Options;
  constructor(options: Options) {
    this.#options = options;
  }

  // Starts the person's identity if they have none, and links this session if it can. Throws if the cloud's list isn't one
  // to believe.
  async look(signal?: AbortSignal): Promise<Linked | Unlinked> {
    const { api, store, userId } = this.#options;
    const options = signal ? { signal } : {};
    let isNew = false;
    for (let i = 0; i < MAX_TRIES; i++) {
      const kept = (await store.get(userId)) ?? (await store.make(userId, null));
      const { key, trusted } = kept;
      const found = await this.#getDevices(key, options);
      const { sessionId, isLinked } = found;
      if (!found.identity) {
        await this.#start(key, new Uint8Array());
        isNew = true;
        continue;
      }
      const identity = new CheckedIdentity(found.identity);
      const { id, newest } = identity;
      const isTrusted = !!trusted && isSameKey(trusted.id, id);
      if (isTrusted && !identity.follows(trusted.newest)) continue;
      const isOnList = identity.devices.get(bytesToHex(key.publicKey));
      if (isOnList === undefined) return { is: "unlinked", key, replaces: id, sessionId };
      if (!isOnList) {
        // A key can't be added twice.
        await store.make(userId, key);
        continue;
      }
      // Another tab may have started or found it since.
      if (!isTrusted) continue;
      if (!isSameKey(trusted.newest, newest)) await store.trust(userId, key, { id, newest });
      if (!isLinked) {
        const signature = await signSession(key, sessionId);
        await api.linkSession({ deviceKey: key.publicKey, signature }, options);
        isNew = true;
        continue;
      }
      return { ...found, is: "linked", isNew, key, identity };
    }
    throw new Error("The list of devices keeps changing, or isn't the one this device knows");
  }

  async #getDevices(key: DeviceKey, options: { signal?: AbortSignal } = {}) {
    const { api, userId } = this.#options;
    const found = await api.getDevices({ deviceKey: key.publicKey }, options);
    if (found.userId !== userId) {
      throw new ConnectError("someone else signed in on another page", Code.Unauthenticated);
    }
    return found;
  }

  // For someone who lost their other devices. Households only know the earlier identity until an owner lets them back in.
  async startAgain({ key, replaces }: Pick<Unlinked, "key" | "replaces">): Promise<void> {
    const { store, userId } = this.#options;
    // The cloud refuses a key that was on the earlier identity's list.
    const made = await store.make(userId, key);
    await this.#start(made.key, replaces);
  }

  async #start(key: DeviceKey, replaces: Uint8Array) {
    const { api, store, userId, name, kind } = this.#options;
    const statement = await startIdentity(key);
    const { sessionId } = await this.#getDevices(key);
    const signature = await signSession(key, sessionId);
    // Before the cloud has it, because this device wouldn't believe it otherwise.
    const id = sha256(statement.statement);
    await store.trust(userId, key, { id, newest: id });
    try {
      await api.startIdentity({ statement, signature, name, kind, replaces });
    } catch (error) {
      // Another tab or device was first, which look finds.
      if (![Code.Aborted, Code.AlreadyExists].includes(codeOf(error))) throw error;
    }
  }

  // On a new device, until one that's linked has added it. Shows codes for the person to type there. After too many wrong
  // ones, only go on if the person asks to.
  async waitForApproval(
    { key }: Pick<Unlinked, "key">,
    { onChange, untilInFront, signal }: Waiting,
  ): Promise<"approved" | "too-many-wrong"> {
    const { api, name, kind } = this.#options;
    let code = "";
    let wrong = 0;
    const patiently = patient(signal, (isLate) => onChange({ code, isLate }));
    const { publicKey: deviceKey } = key;
    while (wrong < WRONG_CODES) {
      if (!code) {
        code = newCode();
        onChange({ code, isLate: false });
      }
      const started = start(code, contextFor(deviceKey));
      const approvalId = await patiently(async () => {
        // Another tab may have signed in again since.
        const { sessionId } = await this.#getDevices(key);
        const signature = await signSession(key, sessionId);
        try {
          const request = { deviceKey, signature, name, kind, cpace: started.message };
          return (await api.askForApproval(request)).approvalId;
        } catch (error) {
          // The other device added this one just after it stopped waiting for that.
          if (codeOf(error) === Code.AlreadyExists) return null;
          throw error;
        }
      });
      if (!approvalId) return "approved";
      const withdraw = () => api.withdrawApproval({ approvalId });
      const outcome = await this.#answered(key, approvalId, started, {
        patiently,
        signal,
      }).catch((error) => {
        // So that the other devices stop asking for a code that nobody can see any more.
        if (signal.aborted) withdraw().catch(() => {});
        throw error;
      });
      if (outcome === "approved") return outcome;
      if (outcome === "wrong" && ++wrong === WRONG_CODES) {
        // It tells the other device that the code was wrong. After earlier ones, the next request does.
        await patiently(withdraw);
      }
      if (outcome === "over") {
        code = "";
        await untilInFront(signal);
      }
    }
    return "too-many-wrong";
  }

  async #answered(
    key: DeviceKey,
    approvalId: string,
    started: Started,
    { patiently, signal }: { patiently: ReturnType<typeof patient>; signal: AbortSignal },
  ) {
    const { api, store, userId } = this.#options;
    const endsAt = Date.now() + CODE_LASTS_MS;
    let confirmedAt: number | undefined;
    while (Date.now() < endsAt) {
      await sleep(POLL_MS, signal);
      const found = await patiently(() => unlessGone(api.getApproval({ approvalId })));
      if (!found) {
        const now = await patiently(() => this.look());
        return now.is === "linked" ? "approved" : "over";
      }
      if (confirmedAt !== undefined) {
        // The other device ended before it could add this one, and can only start over with another request.
        if (Date.now() - confirmedAt > OTHER_DEVICE_MS) return "stuck";
        continue;
      }
      if (!found.answer.length) continue;
      const { identityId, answerConfirmation } = found;
      const shared = finish(started, found.answer);
      if (!shared) return "wrong";
      if (!equalBytes(confirmationOf(shared, "linked", identityId), answerConfirmation)) {
        return "wrong";
      }
      await store.trust(userId, key, { id: identityId, newest: identityId });
      const confirmation = confirmationOf(shared, "new");
      const confirmed = { approvalId, identityId, answer: found.answer, confirmation };
      if (await patiently(() => unlessGone(api.confirmApproval(confirmed)))) {
        confirmedAt = Date.now();
      }
    }
    return "over";
  }

  async #approve(
    linked: Linked,
    approval: DeviceApproval,
    code: string,
    signal: AbortSignal,
  ): Promise<Approved | "too-late"> {
    const { api } = this.#options;
    const identityId = linked.identity.id;
    const { id: approvalId, deviceKey } = approval;
    const { message, key } = answer(code, contextFor(deviceKey), approval.cpace);
    const confirmation = confirmationOf(key, "linked", identityId);
    const answered = { approvalId, cpace: message, identityId, confirmation };
    const sent = api.answerApproval(answered, { signal });
    if (!(await unlessGone(sent))) return "too-late";

    const endsAt = Date.now() + OTHER_DEVICE_MS;
    let failure: unknown;
    while (Date.now() < endsAt) {
      await sleep(POLL_MS, signal);
      let found: GetApprovalResponse | null;
      try {
        found = await unlessGone(api.getApproval({ approvalId }, { signal }));
        failure = undefined;
      } catch (error) {
        if (codeOf(error) === Code.Unauthenticated) throw error;
        // The new device can have the answer already, and then only waits for this one for so long.
        failure = error;
        continue;
      }
      if (!found) {
        // The new device asks again if the code was wrong, but not after too many of them, or if someone left its page.
        const { approvals } = await this.#lookLinked(signal);
        const next = approvals.find((one) => isSameKey(one.deviceKey, deviceKey));
        if (!next) return "over";
        // It hadn't heard that the cloud got its request, so it sent it again without seeing the answer.
        return equalBytes(next.cpace, approval.cpace) ? "too-late" : "wrong-code";
      }
      if (!found.confirmation.length) continue;
      // The new device only confirms an answer with the right code, so another of the person's devices answered after this one.
      if (!equalBytes(confirmationOf(key, "new"), found.confirmation)) return "too-late";
      const added = this.#change(linked, deviceKey, { isAdded: true, approvalId, signal });
      return (await unlessGone(added)) ? "approved" : "over";
    }
    if (failure) throw failure;
    return "no-answer";
  }

  // On a linked device, with the code that the person read from the new one. That one replaces its request now and then, so
  // this waits for the next if one is over before it's answered. After that, the next one can have another code.
  async approve(deviceKey: Uint8Array, code: string, signal: AbortSignal): Promise<Approved> {
    const startedAt = Date.now();
    let lateId = "";
    // The cloud could use each try to guess a code.
    let triesLeft = 2;
    for (;;) {
      const now = await this.#lookLinked(signal);
      if (now.identity.has(deviceKey)) return "approved";
      const approval = now.approvals.find((one) => isSameKey(one.deviceKey, deviceKey));
      if (approval && approval.id !== lateId) {
        if (!triesLeft) return "over";
        triesLeft--;
        const outcome = await this.#approve(now, approval, code, signal);
        if (outcome === "approved") return outcome;
        if (outcome !== "too-late") {
          // Another of the person's devices can have approved it.
          const after = await this.#lookLinked(signal).catch(() => null);
          return after?.identity.has(deviceKey) ? "approved" : outcome;
        }
        lateId = approval.id;
        continue;
      }
      // While its request is still there, the new device waits for a linked one that it confirmed, such as this one before the
      // connection was lost.
      const waitsMs = NEXT_REQUEST_MS + (approval ? OTHER_DEVICE_MS : 0);
      if (Date.now() - startedAt > waitsMs) return approval ? "no-answer" : "over";
      await sleep(POLL_MS, signal);
    }
  }

  async #lookLinked(signal?: AbortSignal): Promise<Linked> {
    const now = await this.look(signal);
    if (now.is !== "linked") throw new Error("This device was removed");
    return now;
  }

  // Returns where that leaves the new device. It's "in" if another of the person's devices approved it already. It's "out"
  // if it was signed out, or stopped asking by itself, and then it can ask again.
  async decline(deviceKey: Uint8Array): Promise<"in" | "out"> {
    let failure: unknown;
    for (let i = 0; i < MAX_TRIES; i++) {
      const { identity, approvals } = await this.#lookLinked();
      if (identity.has(deviceKey)) return "in";
      const approval = approvals.find((one) => isSameKey(one.deviceKey, deviceKey));
      if (!approval) return "out";
      if (failure) throw failure;
      try {
        await this.#options.api.declineApproval({ approvalId: approval.id });
        return "out";
      } catch (error) {
        // Others can mean that it worked without the answer getting here.
        if (codeOf(error) !== Code.NotFound) failure = error;
      }
    }
    throw new Error("The new device keeps replacing its request");
  }

  async rename(deviceKey: Uint8Array, name: string): Promise<void> {
    await this.#options.api.renameDevice({ deviceKey, name });
  }

  // Returns this device with its new list, which home servers have to hear of.
  async remove(linked: Linked, deviceKey: Uint8Array): Promise<LinkedDevice> {
    const identity = await this.#change(linked, deviceKey, { isAdded: false });
    return { key: linked.key, identity };
  }

  async #change(
    { key, identity: known }: Linked,
    deviceKey: Uint8Array,
    {
      isAdded,
      approvalId,
      signal,
    }: { isAdded: boolean; approvalId?: string; signal?: AbortSignal },
  ): Promise<CheckedIdentity> {
    const { api, store, userId } = this.#options;
    let identity = known;
    for (let i = 1; identity.devices.get(bytesToHex(deviceKey)) !== isAdded; i++) {
      const statement = await (isAdded ? addDevice : removeDevice)(key, identity, deviceKey);
      try {
        const change = { statement, ...(approvalId && { approvalId }) };
        await api.changeDevices(change, signal ? { signal } : {});
        const changed = identity.with(statement);
        await store.trust(userId, key, changed);
        return changed;
      } catch (error) {
        // Another device can have changed the list first, or it worked without the answer getting here. That's also worth
        // knowing if the signal ended it, but the person has waited long enough by then.
        const now = await this.#lookLinked(AbortSignal.timeout(CHECK_WITHIN_MS)).catch((reason) => {
          const isOut = codeOf(reason) === Code.Unauthenticated;
          const wasOut = codeOf(error) === Code.Unauthenticated;
          if (isOut && !wasOut && isSameKey(deviceKey, key.publicKey)) return null;
          throw error;
        });
        // This device removed itself, which signed it out.
        if (!now) return identity.with(statement);
        const isDone = now.identity.devices.get(bytesToHex(deviceKey)) === isAdded;
        const canGoOn = codeOf(error) === Code.Aborted && i < MAX_TRIES;
        if (!isDone && !canGoOn) throw error;
        ({ identity } = now);
      }
    }
    return identity;
  }

  // Has this device join the person's newest identity, once one of its devices approves it. Does nothing if this one is the
  // newest by now.
  async leaveIdentity({ key }: Pick<Linked, "key">): Promise<void> {
    const { store, userId } = this.#options;
    // Also so that nothing changes while the cloud can't be reached.
    if (!(await this.#lookLinked()).newerIdentityAt) return;
    await store.make(userId, key);
  }

  // Signs out the person's devices that have another identity. Those that a household lets in still work there after signing
  // in again.
  async keepIdentity(): Promise<void> {
    await this.#lookLinked();
    try {
      await this.#options.api.keepIdentity({});
    } catch (error) {
      // It can have worked without the answer getting here.
      const now = await this.#lookLinked().catch(() => null);
      if (!now || now.newerIdentityAt) throw error;
    }
  }
}

async function unlessGone<T>(call: Promise<T>): Promise<T | null> {
  try {
    return await call;
  } catch (error) {
    if (codeOf(error) === Code.NotFound) return null;
    throw error;
  }
}

function finish(started: Started, answered: Uint8Array): Uint8Array | null {
  try {
    return started.finish(answered);
  } catch {
    return null;
  }
}

// Tries each call again until it works, except once the person is signed out.
const patient =
  (signal: AbortSignal, onLate: (isLate: boolean) => void) =>
  async <T>(call: () => Promise<T>): Promise<T> => {
    for (let failures = 0; ; failures++) {
      try {
        const answered = await call();
        if (failures >= PATIENT_RETRIES) onLate(false);
        return answered;
      } catch (error) {
        if (codeOf(error) === Code.Unauthenticated || error instanceof StorageFailed) throw error;
        if (failures + 1 === PATIENT_RETRIES) onLate(true);
      }
      await sleep(RETRY_MS, signal);
    }
  };
