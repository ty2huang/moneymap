import { getRandomValues } from "expo-crypto";

// Hermes has no Web Crypto. The channel to the home server and new ids need random numbers from it.
if (!globalThis.crypto?.getRandomValues) {
  Object.defineProperty(globalThis, "crypto", {
    value: { ...globalThis.crypto, getRandomValues },
    configurable: true,
  });
}
