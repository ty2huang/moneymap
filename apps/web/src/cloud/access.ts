import { Code } from "@connectrpc/connect";
import { bytesToHex } from "@noble/hashes/utils.js";
import { KEY_LENGTH } from "../channel/channel";
import { type Access, AccessRefused, type GetAccess } from "../data/client";
import { accessTokens, codeOf } from "./api";

// Tokens last 10 minutes.
export const RENEW_EVERY_MS = 8 * 60_000;
const OFTEN_MS = 5000;
const SELDOM_MS = 64_000;
const LOOK_OFTEN_FOR_MS = 5 * 60_000;

const storageKey = (householdId: string) => `moneymap.server.${householdId}`;

// This browser remembers each household's server, and asks before it connects to another one. Otherwise whoever can
// change what the cloud says could send people to a server of their own.
export const trustServer = (householdId: string, serverKey: Uint8Array) =>
  localStorage.setItem(storageKey(householdId), bytesToHex(serverKey));

export class HouseholdAccess {
  readonly #householdId: string;
  #last: { access: Access & { serverKey: Uint8Array }; at: number } | undefined;
  #lookingSince = 0;

  constructor(householdId: string) {
    this.#householdId = householdId;
  }

  // What the cloud last said the household's server is.
  get serverKey(): Uint8Array | undefined {
    return this.#last?.access.serverKey;
  }

  get: GetAccess = async ({ isRefused }) => {
    // While a home server is offline, apps try it again every few seconds. The cloud isn't asked each time for long,
    // because its free plan limits requests. A server that was just paired or started has an address within a minute.
    const now = Date.now();
    const age = this.#last ? now - this.#last.at : Number.POSITIVE_INFINITY;
    if (age > 2 * SELDOM_MS) this.#lookingSince = now;
    const wait = now - this.#lookingSince < LOOK_OFTEN_FOR_MS ? OFTEN_MS : SELDOM_MS;
    const wasTooOld = this.#last?.access.url && !this.#last.access.serverKey.length;
    if (!this.#last || wasTooOld || age > wait || isRefused)
      this.#last = { access: await this.#ask(), at: Date.now() };
    const { access } = this.#last;
    if (!access.url) throw new Error("The home server has no address yet");
    this.#checkServer(access.serverKey);
    return access;
  };

  async #ask() {
    try {
      const { url, accessToken, channelKey } = await accessTokens.createAccessToken({
        householdId: this.#householdId,
      });
      return { url, token: accessToken, serverKey: channelKey };
    } catch (error) {
      const code = codeOf(error);
      if (code === Code.Unauthenticated) throw new AccessRefused("signed-out");
      if (code === Code.NotFound) throw new AccessRefused("no-access");
      throw error;
    }
  }

  #checkServer(serverKey: Uint8Array) {
    if (serverKey.length !== KEY_LENGTH) throw new AccessRefused("server-too-old");
    const known = localStorage.getItem(storageKey(this.#householdId));
    if (!known) trustServer(this.#householdId, serverKey);
    else if (known !== bytesToHex(serverKey)) throw new AccessRefused("server-changed");
  }
}
