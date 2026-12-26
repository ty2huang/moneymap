import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";

// The app's side of the encryption that packages/contract's session.proto describes. The names in the handshake are
// those of the Noise specification: https://noiseprotocol.org/noise.html

const NAME = utf8ToBytes("Noise_NK_25519_ChaChaPoly_SHA256");
const PROLOGUE = utf8ToBytes("MoneyMap channel 1");
const NOTHING = new Uint8Array();

export const KEY_LENGTH = 32;
const TAG_LENGTH = 16;
const MAX_FRAME = 65_535;
const MAX_PIECE = MAX_FRAME - TAG_LENGTH - 1;
const MORE = 0;
const LAST = 1;

export class CipherState {
  readonly #key: Uint8Array;
  #count = 0n;
  constructor(key: Uint8Array) {
    this.#key = key;
  }
  encrypt(plaintext: Uint8Array, ad?: Uint8Array): Uint8Array {
    return this.#next(ad).encrypt(plaintext);
  }
  // Throws if the ciphertext isn't the next one, unchanged.
  decrypt(ciphertext: Uint8Array, ad?: Uint8Array): Uint8Array {
    return this.#next(ad).decrypt(ciphertext);
  }
  #next(ad?: Uint8Array) {
    const nonce = new Uint8Array(12);
    new DataView(nonce.buffer).setBigUint64(4, this.#count++, true);
    return chacha20poly1305(this.#key, nonce, ad);
  }
}

function hkdf2(chainingKey: Uint8Array, input: Uint8Array): [Uint8Array, Uint8Array] {
  const output = hkdf(sha256, input, chainingKey, undefined, 2 * KEY_LENGTH);
  return [output.slice(0, KEY_LENGTH), output.slice(KEY_LENGTH)];
}

export class Channel {
  readonly #send: CipherState;
  readonly #receive: CipherState;
  // What both sides, and nobody in between, know this connection by. It's Noise's handshake hash.
  readonly binding: Uint8Array;
  constructor(send: CipherState, receive: CipherState, binding: Uint8Array) {
    this.#send = send;
    this.#receive = receive;
    this.binding = binding;
  }

  seal(message: Uint8Array): Uint8Array {
    const frames: Uint8Array[] = [];
    let start = 0;
    do {
      const piece = message.subarray(start, start + MAX_PIECE);
      start += MAX_PIECE;
      const mark = start < message.length ? MORE : LAST;
      frames.push(this.#send.encrypt(concatBytes(piece, Uint8Array.of(mark))));
    } while (start < message.length);
    return concatBytes(...frames);
  }

  // Throws if anything was changed, left out or added on the way. Close the connection then.
  open(sealed: Uint8Array): Uint8Array {
    const pieces: Uint8Array[] = [];
    let start = 0;
    do {
      const plaintext = this.#receive.decrypt(sealed.subarray(start, start + MAX_FRAME));
      start += MAX_FRAME;
      const mark = start < sealed.length ? MORE : LAST;
      if (plaintext.at(-1) !== mark) throw new Error("A message was cut off");
      pieces.push(plaintext.subarray(0, -1));
    } while (start < sealed.length);
    return pieces.length === 1 && pieces[0] ? pieces[0] : concatBytes(...pieces);
  }
}

export interface Handshake {
  // To send first.
  first: Uint8Array;
  // Takes the server's answer. Throws if it isn't from the server with the key.
  finish(answer: Uint8Array): Channel;
}

// Leave ephemeralKey out, except to test with a known one.
export function startHandshake(
  serverKey: Uint8Array,
  ephemeralKey = x25519.utils.randomSecretKey(),
): Handshake {
  let chainingKey: Uint8Array = NAME;
  let hash: Uint8Array = NAME;
  const mixHash = (data: Uint8Array) => {
    hash = sha256(concatBytes(hash, data));
  };
  const mixKey = (theirPublicKey: Uint8Array): CipherState => {
    const shared = x25519.getSharedSecret(ephemeralKey, theirPublicKey);
    const [nextChainingKey, key] = hkdf2(chainingKey, shared);
    chainingKey = nextChainingKey;
    return new CipherState(key);
  };

  mixHash(PROLOGUE);
  mixHash(serverKey);
  const e = x25519.getPublicKey(ephemeralKey);
  mixHash(e);
  const sealedNothing = mixKey(serverKey).encrypt(NOTHING, hash);
  mixHash(sealedNothing);

  return {
    first: concatBytes(e, sealedNothing),
    finish(answer) {
      const re = answer.subarray(0, KEY_LENGTH);
      mixHash(re);
      const sealed = answer.subarray(KEY_LENGTH);
      if (mixKey(re).decrypt(sealed, hash).length) {
        throw new Error("The server's answer has something extra");
      }
      mixHash(sealed);
      const [send, receive] = hkdf2(chainingKey, NOTHING);
      return new Channel(new CipherState(send), new CipherState(receive), hash);
    },
  };
}
