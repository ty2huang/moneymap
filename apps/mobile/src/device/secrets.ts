import { File, Paths } from "expo-file-system";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

// Kept in the phone's keychain, which other apps can't read, and left out of its backups.
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// These throw while the keychain can't be used.
export const secrets = {
  get: (key: string) => SecureStore.getItem(key, options) || null,
  set: (key: string, value: string) => SecureStore.setItem(key, value, options),
  // Expo can only delete later, and doesn't say if the app ends before that.
  remove: (key: string) => SecureStore.setItem(key, "", options),
};

// iPhones keep an app's keychain when they delete the app, and whoever installs it again may be someone else.
function forgetLastInstall() {
  const mark = new File(Paths.document, "installed");
  if (mark.exists) return;
  for (const key of ["session", "household"]) secrets.remove(key);
  mark.create();
}

if (Platform.OS === "ios") {
  try {
    forgetLastInstall();
  } catch (error) {
    console.error("Couldn't look for an earlier install", error);
  }
}
