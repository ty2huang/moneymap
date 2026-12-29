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

interface Kept {
  commits: UnsavedCommit[];
  // The names of older files, with edits that are in this one too or were answered since. The app can end before it
  // deletes them.
  replaces: string[];
}

// Null if it can never be read again. Throws if it can't be read for now.
function decrypt(file: File): Kept | null {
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

function open(file: File): { file: File; kept?: Kept | null; error?: unknown } {
  try {
    return { file, kept: decrypt(file) };
  } catch (error) {
    return { file, error };
  }
}

export type UnsavedProblem = "not-kept" | "lost" | "retry-blocked" | "not-removed";

// Of the household that was opened last.
let countAtRisk = () => 0;

// How many edits are gone if that household closes now.
export const unsavedAtRisk = () => countAtRisk();

// For when its person is signed out. Gives back how many edits are lost, because they were only in memory.
export function letGoOfUnsaved(): number {
  const count = countAtRisk();
  countAtRisk = () => 0;
  return count;
}

// A person's edits that their home server doesn't have yet. They're records, so they're encrypted, with a key in the
// phone's keychain. They don't go there themselves, because it's only meant for a few KB.
export function unsavedFile(
  userId: string,
  householdId: string,
  onProblem: (problem: UnsavedProblem) => void,
) {
  const start = `unsaved-${userId}-${householdId}-`;
  // What the next file replaces: the last one, and older ones that couldn't be deleted.
  let files: File[] = [];
  let notKept: UnsavedCommit[] | null = null;
  let onPhone = new Map<string, string | undefined>();
  let retryBlocked = false;
  let isKeySaved = false;

  // Always in a new file: Expo deletes a file before it moves another one over it, and the phone can end the app between
  // the two.
  function keep(commits: UnsavedCommit[]) {
    const key = knownKey() ?? newKey();
    // Android's keychain doesn't say so when a full phone keeps it from saving the key, and still returns it until the app
    // ends. So it's saved again until there was room for the edits too.
    if (!isKeySaved) secrets.set(KEY, bytesToHex(key));
    const nonce = random(NONCE_BYTES);
    const kept: Kept = { commits, replaces: files.map(({ name }) => name) };
    const text = utf8ToBytes(JSON.stringify(kept));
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

  function filesOnPhone(): File[] {
    const entries = new Directory(Paths.document).list();
    // Android gives an empty list if it can't read the folder. At least the file that says who is signed in is there.
    if (!entries.length) throw new Error("The folder can't be read");
    return entries.filter(
      (entry): entry is File => entry instanceof File && entry.name.startsWith(start),
    );
  }

  // Gives back the ones that are still there.
  const removeAll = (old: readonly File[]) =>
    old.filter((file) => {
      try {
        if (file.exists) file.delete();
        return false;
      } catch (error) {
        console.error("Couldn't delete old unsaved edits", error);
        return true;
      }
    });

  const rememberKept = (commits: readonly UnsavedCommit[]) => {
    onPhone = new Map(commits.map(({ commitId, epoch }) => [commitId, epoch]));
  };

  function tryWrite(commits: UnsavedCommit[]) {
    if (!commits.length && !files.length) {
      notKept = null;
      return;
    }
    try {
      const file = keep(commits);
      rememberKept(commits);
      const left = removeAll(files);
      files = commits.length || left.length ? [file, ...left] : removeAll([file]);
      notKept = null;
    } catch (error) {
      console.error("Couldn't keep the unsaved edits", error);
      isKeySaved = false;
      // With no edits left, it's enough if the old files are gone. The oldest go first, because the newest says that it
      // replaces them.
      while (!commits.length && files.length && !removeAll(files.slice(-1)).length) files.pop();
      if (!files.length) onPhone.clear();
      notKept = commits.length || files.length ? commits : null;
    }
  }

  const onlyInMemory = () => notKept?.filter(({ commitId }) => !onPhone.has(commitId)).length ?? 0;

  function atRisk(): number {
    if (notKept) tryWrite(notKept);
    return onlyInMemory();
  }
  countAtRisk = atRisk;

  return {
    write(commits: UnsavedCommit[], removeId?: string) {
      const previous = notKept;
      tryWrite(commits);
      if (removeId && onPhone.has(removeId)) {
        notKept = previous;
        onProblem("not-removed");
        return false;
      }
      const blocked = commits.some(({ commitId, epoch }) => !epoch && onPhone.get(commitId));
      if (blocked && !retryBlocked) onProblem("retry-blocked");
      retryBlocked = blocked;
      if (!blocked && onlyInMemory()) onProblem("not-kept");
      return !blocked;
    },
    // How many edits are gone if the app ends now. Tries again if the last ones couldn't be kept.
    atRisk,
    // Throws if there may be edits that can't be read for now. The household can't open without them: people would enter
    // them again.
    read(): UnsavedCommit[] {
      const found = filesOnPhone()
        .sort((a, b) => (a.name < b.name ? -1 : 1))
        .map(open);
      // Not by their order, because the phone's clock can have been set back.
      const replaced = new Set(found.flatMap(({ kept }) => kept?.replaces ?? []));
      const old = found.filter(({ file }) => replaced.has(file.name));
      const current = found.filter(({ file }) => !replaced.has(file.name));
      const stuck = current.find(({ error }) => error);
      if (stuck) throw stuck.error;
      const lost = current.filter(({ kept }) => !kept);
      if (lost.length) onProblem("lost");
      removeAll(lost.map(({ file }) => file));
      const readable = current.filter(({ kept }) => kept);
      files = [...readable.map(({ file }) => file), ...removeAll(old.map(({ file }) => file))];
      // While the phone still has room for it.
      try {
        if (!knownKey()) newKey();
      } catch (error) {
        console.error("Couldn't make a key for unsaved edits", error);
      }
      const commits = readable.flatMap(({ kept }) => kept?.commits ?? []);
      rememberKept(commits);
      return commits;
    },
  };
}
