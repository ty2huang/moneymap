import { sha256 } from "@noble/hashes/sha2.js";

// Without letters and digits that look alike.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const BITS_EACH = 5;
const LENGTH = 20;

// How people compare a server's public key with the one on MoneyMap Server's own page, which works it out the same way.
export function securityCode(serverKey: Uint8Array): string {
  const bits = Array.from(sha256(serverKey), (byte) => byte.toString(2).padStart(8, "0")).join("");
  const letters = Array.from({ length: LENGTH }, (_, i) => {
    const index = Number.parseInt(bits.slice(i * BITS_EACH, (i + 1) * BITS_EACH), 2);
    return ALPHABET[index];
  });
  return (letters.join("").match(/.{4}/g) ?? []).join("-");
}
