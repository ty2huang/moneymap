import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// Kept in the phone's keychain, which other apps can't read, and left out of its backups.
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const PROOF = new Uint8Array(16 * 1024);

// These throw while the keychain can't be used.
export const secrets = {
  get: (key: string) => SecureStore.getItem(key, options) || null,
  set: (key: string, value: string) => SecureStore.setItem(key, value, options),
  // For what may not be lost: also throws if it could be gone once the app ends. Android's keychain doesn't say so when a
  // full phone keeps it from saving something, and still returns it until then. A file does say so.
  keep(key: string, value: string) {
    secrets.set(key, value);
    const proof = new File(Paths.document, "room");
    try {
      proof.writeSync(PROOF);
      if (proof.size !== PROOF.length) throw new Error("The phone is full");
    } finally {
      if (proof.exists) proof.delete();
    }
  },
  // Expo can only delete later, and doesn't say if the app ends before that.
  remove: (key: string) => SecureStore.setItem(key, "", options),
};

// iPhones keep an app's keychain when they delete the app, and whoever installs it again may be someone else.
function forgetLastInstall() {
  const mark = new File(Paths.document, "installed");
  if (mark.exists) return;
  secrets.remove("household");
  mark.create();
}

if (Platform.OS === "ios") {
  try {
    forgetLastInstall();
  } catch (error) {
    console.error("Couldn't look for an earlier install", error);
  }
}
