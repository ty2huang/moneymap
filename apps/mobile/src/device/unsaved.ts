import type { UnsavedCommit } from "@moneymap/client/data/client";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { Directory, File, Paths } from "expo-file-system";
import { secrets } from "./secrets";

const KEY = "unsaved-key";
const NONCE_BYTES = 24;

const random = (length: number) => crypto.getRandomValues(new Uint8Array(length));

// Throws while the keychain can't be used.
function knownKey(): Uint8Array | null {
  const known = secrets.get(KEY);
  return known ? hexToBytes(known) : null;
}

function newKey(): Uint8Array {
  const key = random(32);
  secrets.set(KEY, bytesToHex(key));
  return key;
}

// Null if it can never be read again.
function open(file: File): UnsavedCommit[] | null {
  const key = knownKey();
  const bytes = file.bytesSync();
  if (!key) return null;
  try {
    const cipher = xchacha20poly1305(key, bytes.subarray(0, NONCE_BYTES));
    return JSON.parse(new TextDecoder().decode(cipher.decrypt(bytes.subarray(NONCE_BYTES))));
  } catch {
    return null;
  }
}

// What can go wrong with a person's edits: the latest ones aren't kept, such as because the phone is full, so they're only
// sent if the app keeps running. Or ones from before can't be read, for now or for good.
export type UnsavedProblem = "not-kept" | "unreadable" | "lost";

// A person's edits that their home server doesn't have yet. They're records, so they're encrypted, with a key in the
// phone's keychain. They don't go there themselves, because it's only meant for a few KB.
export function unsavedFile(
  userId: string,
  householdId: string,
  onProblem: (problem: UnsavedProblem) => void,
) {
  const start = `unsaved-${userId}-${householdId}-`;
  // Each opening of the household writes to a file of its own, so that it never replaces edits that it couldn't read.
  // UUIDv7s sort by time.
  const file = new File(Paths.document, `${start}${uuidv7()}`);
  let earlier: File[] = [];
  return {
    read(): UnsavedCommit[] {
      const commits: UnsavedCommit[] = [];
      const found = new Directory(Paths.document)
        .list()
        .filter((entry): entry is File => entry instanceof File && entry.name.startsWith(start))
        .sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const one of found) {
        try {
          const kept = open(one);
          if (kept) {
            commits.push(...kept);
            earlier.push(one);
          } else {
            onProblem("lost");
            one.delete();
          }
        } catch (error) {
          console.error("Couldn't read unsaved edits", error);
          onProblem("unreadable");
        }
      }
      return commits;
    },
    write(commits: UnsavedCommit[]) {
      try {
        if (commits.length) {
          const key = knownKey() ?? newKey();
          const nonce = random(NONCE_BYTES);
          const text = utf8ToBytes(JSON.stringify(commits));
          const next = new File(Paths.document, `new-${start}`);
          next.writeSync(concatBytes(nonce, xchacha20poly1305(key, nonce).encrypt(text)));
          // The phone can end the app halfway through writing, but not halfway through this.
          next.moveSync(file, { overwrite: true });
        } else if (file.exists) file.delete();
        // What was in these is in the commits, unless the server has it.
        for (const one of earlier) one.delete();
        earlier = [];
      } catch (error) {
        console.error("Couldn't keep the unsaved edits", error);
        if (commits.length) onProblem("not-kept");
      }
    },
  };
}
