import * as SecureStore from "expo-secure-store";

// Kept in the phone's keychain, which other apps can't read, and left out of its backups.
const options = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export const secrets = {
  get: (key: string) => SecureStore.getItem(key, options),
  set: (key: string, value: string) => SecureStore.setItem(key, value, options),
  remove: (key: string) => void SecureStore.deleteItemAsync(key, options),
};
