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
  // The files with these edits, or with older ones that aren't needed anymore.
  let files: File[] = [];
  let notKept: UnsavedCommit[] | null = null;
  let isKeySaved = false;

  // Always in a new file: Expo deletes a file before it moves another one over it, and the phone can end the app between
  // the two. That way one that couldn't be read isn't replaced either.
  function keep(commits: UnsavedCommit[]) {
    const key = knownKey() ?? newKey();
    // Android's keychain doesn't say so when a full phone keeps it from saving the key, and still returns it until the app
    // ends. So it's saved again until there was room for the edits too.
    if (!isKeySaved) secrets.set(KEY, bytesToHex(key));
    const nonce = random(NONCE_BYTES);
    const text = utf8ToBytes(JSON.stringify(commits));
    const bytes = concatBytes(nonce, xchacha20poly1305(key, nonce).encrypt(text));
    const unfinished = new File(Paths.document, `new-${start}`);
    unfinished.writeSync(bytes);
    // On a full phone, Android can stop partway without an error.
    if (unfinished.size !== bytes.length) throw new Error("Only a part was written");
    // UUIDv7s sort by time.
    const file = new File(Paths.document, `${start}${uuidv7()}`);
    unfinished.moveSync(file);
    isKeySaved = true;
    return file;
  }

  function removeAll(old: readonly File[]) {
    for (const file of old) {
      try {
        if (file.exists) file.delete();
      } catch (error) {
        // The server doesn't save an edit twice, so it's only in the way.
        console.error("Couldn't delete old unsaved edits", error);
      }
    }
  }

  function write(commits: UnsavedCommit[]) {
    try {
      const old = files;
      files = commits.length ? [keep(commits)] : [];
      notKept = null;
      removeAll(old);
    } catch (error) {
      console.error("Couldn't keep the unsaved edits", error);
      notKept = commits;
      isKeySaved = false;
      onProblem("not-kept");
    }
  }

  return {
    write,
    // Whether the edits are still there after the app ends. Tries again if the last ones couldn't be kept.
    isKept(): boolean {
      if (notKept) write(notKept);
      return !notKept;
    },
    read(): UnsavedCommit[] {
      const commits = new Map<string, UnsavedCommit>();
      const found = new Directory(Paths.document)
        .list()
        .filter((entry): entry is File => entry instanceof File && entry.name.startsWith(start))
        .sort((a, b) => (a.name < b.name ? -1 : 1));
      for (const file of found) {
        try {
          const kept = open(file);
          // The app can end before it deletes the file that a newer one replaced.
          for (const commit of kept ?? []) commits.set(commit.commitId, commit);
          if (kept) files.push(file);
          else {
            onProblem("lost");
            removeAll([file]);
          }
        } catch (error) {
          console.error("Couldn't read unsaved edits", error);
          onProblem("unreadable");
        }
      }
      // While the phone still has room for it.
      try {
        if (!knownKey()) newKey();
      } catch (error) {
        console.error("Couldn't make a key for unsaved edits", error);
      }
      return [...commits.values()];
    },
  };
}
