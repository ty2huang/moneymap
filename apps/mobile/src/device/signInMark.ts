import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import { File, Paths } from "expo-file-system";

const file = () => new File(Paths.document, "signed-in");
const hashOf = (token: string) => bytesToHex(sha256(utf8ToBytes(token)));

function isFor(token: string) {
  const mark = file();
  return mark.exists && mark.textSync() === hashOf(token);
}

// Says which session in the keychain counts. A full phone can keep what's in the keychain from being replaced or removed,
// on Android without an error, but it can always delete a file.
export const signInMark = {
  isFor,
  set(token: string) {
    file().writeSync(hashOf(token));
    // On a full phone, Android can stop partway without an error.
    if (!isFor(token)) throw new Error("Only a part was written");
  },
  remove() {
    const mark = file();
    if (mark.exists) mark.delete();
  },
};
