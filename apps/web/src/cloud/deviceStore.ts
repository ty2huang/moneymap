import {
  type DeviceStore,
  type KeptDevice,
  StorageFailed,
  type TrustedIdentity,
} from "@moneymap/client/cloud/devices";
import type { DeviceKey } from "@moneymap/client/identity/identity";

const NAME = "moneymap-devices";
const TABLE = "devices";
const ALGORITHM = { name: "ECDSA", namedCurve: "P-256" };

// By the person's id. The private key can be used here, but nothing can read it, not even this app.
interface Row {
  privateKey: CryptoKey;
  publicKey: Uint8Array<ArrayBuffer>;
  trusted: TrustedIdentity | null;
}

function answerOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function open(): Promise<IDBDatabase> {
  const request = indexedDB.open(NAME, 1);
  request.onupgradeneeded = () => void request.result.createObjectStore(TABLE);
  return answerOf(request);
}

// Runs change with what's kept now, and keeps what it returns. Other tabs wait until that's done.
async function update(userId: string, change: (now: Row | undefined) => Row | undefined) {
  let database: IDBDatabase | undefined;
  try {
    database = await open();
    // Otherwise a browser that ends right away could lose the key of someone's only device.
    const transaction = database.transaction(TABLE, "readwrite", { durability: "strict" });
    const saved = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
    });
    const table = transaction.objectStore(TABLE);
    const changed = async () => {
      const now = (await answerOf(table.get(userId))) as Row | undefined;
      const next = change(now);
      if (next !== now) table.put(next, userId);
      return next;
    };
    const [next] = await Promise.all([changed(), saved]);
    return next;
  } catch (error) {
    throw new StorageFailed("Couldn't keep this device's key", { cause: error });
  } finally {
    database?.close();
  }
}

function deviceIn({ privateKey, publicKey, trusted }: Row): KeptDevice {
  const how = { name: "ECDSA", hash: "SHA-256" };
  const key: DeviceKey = {
    publicKey,
    sign: async (data) =>
      new Uint8Array(await crypto.subtle.sign(how, privateKey, new Uint8Array(data))),
  };
  return { key, trusted };
}

// Browsers may delete what sites keep when the disk is full. Firefox is left out because it asks the person, who can't
// know what that's about.
function keepWhenFull() {
  if (!navigator.userAgent.includes("Firefox/")) navigator.storage?.persist().catch(() => {});
}

const isSame = (a: Uint8Array, b: Uint8Array) => indexedDB.cmp(a, b) === 0;

export const deviceStore: DeviceStore = {
  async get(userId) {
    const kept = await update(userId, (now) => now);
    return kept ? deviceIn(kept) : null;
  },
  async make(userId, replaces) {
    const { privateKey, publicKey } = await crypto.subtle.generateKey(ALGORITHM, false, [
      "sign",
      "verify",
    ]);
    const made: Row = {
      privateKey,
      publicKey: new Uint8Array(await crypto.subtle.exportKey("raw", publicKey)),
      trusted: null,
    };
    const isReplaced = (now: Row) => replaces !== null && isSame(now.publicKey, replaces.publicKey);
    const kept = await update(userId, (now) => (now && !isReplaced(now) ? now : made));
    keepWhenFull();
    return deviceIn(kept ?? made);
  },
  async trust(userId, key, { id, newest }) {
    await update(userId, (now) =>
      now && isSame(now.publicKey, key.publicKey) ? { ...now, trusted: { id, newest } } : now,
    );
  },
};
