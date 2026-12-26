import {
  type DeviceStore,
  isSameKey,
  type KeptDevice,
  StorageFailed,
  type TrustedIdentity,
} from "@moneymap/client/cloud/devices";
import { newSecretKey, softwareKey } from "@moneymap/client/identity/softwareKey";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils.js";
import { secrets } from "../device/secrets";

const keyOf = (userId: string) => `device.${userId}`;

interface Kept {
  secret: Uint8Array;
  trusted: TrustedIdentity | null;
}

function read(userId: string): Kept | null {
  const [secret, id, newest] = secrets.get(keyOf(userId))?.split(".") ?? [];
  if (!secret) return null;
  const trusted = id && newest ? { id: hexToBytes(id), newest: hexToBytes(newest) } : null;
  return { secret: hexToBytes(secret), trusted };
}

function keep(userId: string, { secret, trusted }: Kept) {
  const all = trusted ? [secret, trusted.id, trusted.newest] : [secret];
  secrets.keep(keyOf(userId), all.map((bytes) => bytesToHex(bytes)).join("."));
}

const deviceIn = ({ secret, trusted }: Kept): KeptDevice => ({
  key: softwareKey(secret),
  trusted,
});

async function storing<T>(use: () => T): Promise<T> {
  try {
    return use();
  } catch (error) {
    throw new StorageFailed("Couldn't use the keychain for this device's key", { cause: error });
  }
}

// The key can be read here, unlike in browsers: Expo has no way to sign with one that stays in the phone's own hardware.
// https://docs.expo.dev/versions/latest/sdk/securestore/
export const deviceStore: DeviceStore = {
  get: (userId) =>
    storing(() => {
      const kept = read(userId);
      return kept && deviceIn(kept);
    }),
  make: (userId, replaces) =>
    storing(() => {
      const kept = read(userId);
      if (kept) {
        const device = deviceIn(kept);
        if (!replaces || !isSameKey(device.key.publicKey, replaces.publicKey)) return device;
      }
      const made: Kept = { secret: newSecretKey(), trusted: null };
      keep(userId, made);
      return deviceIn(made);
    }),
  trust: (userId, { id, newest }) =>
    storing(() => {
      const kept = read(userId);
      if (kept) keep(userId, { ...kept, trusted: { id, newest } });
    }),
};
