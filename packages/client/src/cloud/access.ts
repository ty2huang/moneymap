import { type Client, Code } from "@connectrpc/connect";
import type { AccessTokenService } from "@moneymap/contract/cloud";
import type { Identity } from "@moneymap/contract/identity";
import { bytesToHex } from "@noble/hashes/utils.js";
import { KEY_LENGTH } from "../channel/channel";
import { type Access, AccessRefused, type GetAccess } from "../data/client";
import { CheckedIdentity } from "../identity/identity";
import { proveDevice } from "../identity/proof";
import { codeOf } from "./calls";
import { isSameKey, type LinkedDevice } from "./devices";

// Tokens last 10 minutes.
export const RENEW_EVERY_MS = 8 * 60_000;
const OFTEN_MS = 5000;
const SELDOM_MS = 64_000;
const LOOK_OFTEN_FOR_MS = 5 * 60_000;

// This device remembers each household's server, and asks before it connects to another one. Otherwise whoever can change
// what the cloud says could send people to a server of their own.
export interface KnownServers {
  get: (householdId: string) => string | null;
  set: (householdId: string, server: string) => void;
}

export interface AccessOptions {
  householdId: string;
  device: LinkedDevice;
  accessTokens: Client<typeof AccessTokenService>;
  servers: KnownServers;
}

export class HouseholdAccess {
  readonly #options: AccessOptions;
  #last: { access: Access & { serverKey: Uint8Array }; at: number } | undefined;
  #lookingSince = 0;

  constructor(options: AccessOptions) {
    this.#options = options;
  }

  // What the cloud last said the household's server is.
  get serverKey(): Uint8Array | undefined {
    return this.#last?.access.serverKey;
  }

  // For after the person has checked that it's the right one.
  trust(serverKey: Uint8Array) {
    const { householdId, servers } = this.#options;
    servers.set(householdId, bytesToHex(serverKey));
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
    const { householdId, accessTokens } = this.#options;
    try {
      const answer = await accessTokens.createAccessToken({ householdId });
      const { url, accessToken, channelKey, identity } = answer;
      return { url, token: accessToken, serverKey: channelKey, prove: this.#proveWith(identity) };
    } catch (error) {
      if (error instanceof AccessRefused) throw error;
      const code = codeOf(error);
      if (code === Code.PermissionDenied) throw new AccessRefused("unknown-device");
      if (code === Code.Unauthenticated) throw new AccessRefused("signed-out");
      if (code === Code.NotFound) throw new AccessRefused("no-access");
      throw error;
    }
  }

  #proveWith(message: Identity | undefined) {
    const { key, identity } = this.#options.device;
    const now = message && new CheckedIdentity(message);
    // Another one could have devices on it that aren't this person's.
    if (!now || !isSameKey(now.id, identity.id)) throw new AccessRefused("unknown-device");
    // The cloud could leave out that a device was removed.
    const newest = now.follows(identity.newest) ? now : identity;
    return (binding: Uint8Array) => proveDevice(key, newest, binding);
  }

  #checkServer(serverKey: Uint8Array) {
    if (serverKey.length !== KEY_LENGTH) throw new AccessRefused("server-too-old");
    const { householdId, servers } = this.#options;
    const known = servers.get(householdId);
    if (!known) this.trust(serverKey);
    else if (known !== bytesToHex(serverKey)) throw new AccessRefused("server-changed");
  }
}
