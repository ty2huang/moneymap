import { p256 } from "@noble/curves/nist.js";
import { randomBytes } from "@noble/hashes/utils.js";
import type { DeviceKey } from "./identity";

export const newSecretKey = () => randomBytes(32);

// For devices that can't sign without giving the app its secret key.
export const softwareKey = (secret: Uint8Array): DeviceKey => ({
  publicKey: p256.getPublicKey(secret, false),
  sign: async (data) => p256.sign(data, secret, { lowS: false }),
});
