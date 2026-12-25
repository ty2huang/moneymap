import type { UnsavedCommit } from "@moneymap/client/data/client";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { File, Paths } from "expo-file-system";
import { secrets } from "./secrets";

const KEY = "unsaved-key";
const NONCE_BYTES = 24;

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

function openKey(): Uint8Array {
  const known = secrets.get(KEY);
  if (known) return hexToBytes(known);
  const key = random(32);
  secrets.set(KEY, bytesToHex(key));
  return key;
}

// A person's edits that their home server doesn't have yet. They're records, so the file is encrypted, with a key in the
// phone's keychain. They don't go there themselves, because it's only meant for a few KB.
export function unsavedFile(userId: string, householdId: string) {
  const name = `unsaved-${userId}-${householdId}`;
  const file = () => new File(Paths.document, name);
  let key: Uint8Array | undefined;
  return {
    read(): UnsavedCommit[] {
      if (!file().exists) return [];
      try {
        key ??= openKey();
        const bytes = file().bytesSync();
        const cipher = xchacha20poly1305(key, bytes.subarray(0, NONCE_BYTES));
        return JSON.parse(new TextDecoder().decode(cipher.decrypt(bytes.subarray(NONCE_BYTES))));
      } catch (error) {
        console.error("Couldn't read the unsaved edits", error);
        return [];
      }
    },
    write(commits: UnsavedCommit[]) {
      try {
        if (!commits.length) {
          if (file().exists) file().delete();
          return;
        }
        key ??= openKey();
        const nonce = random(NONCE_BYTES);
        const text = utf8ToBytes(JSON.stringify(commits));
        const next = new File(Paths.document, `${name}.new`);
        next.writeSync(concatBytes(nonce, xchacha20poly1305(key, nonce).encrypt(text)));
        // The phone can end the app halfway through writing, but not halfway through this.
        next.moveSync(file(), { overwrite: true });
      } catch (error) {
        // They're still sent if the app keeps running.
        console.error("Couldn't keep the unsaved edits", error);
      }
    },
  };
}
