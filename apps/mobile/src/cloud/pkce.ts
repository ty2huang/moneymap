import { base64Encode } from "@bufbuild/protobuf/wire";
import { sha256 } from "@noble/hashes/sha2.js";
import { utf8ToBytes } from "@noble/hashes/utils.js";

const base64url = (bytes: Uint8Array) => base64Encode(bytes, "url");

export const newSecret = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const challengeOf = (secret: string) => base64url(sha256(utf8ToBytes(secret)));
