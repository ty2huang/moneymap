import { softwareKey } from "./softwareKey";

// The same key for the same number.
export const testKey = (number: number) => softwareKey(new Uint8Array(32).fill(number));
