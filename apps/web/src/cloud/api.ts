import { Code, ConnectError, createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  AccessTokenService,
  type GetMeResponse,
  HouseholdService,
  type Member as MemberMessage,
  Role,
  UserService,
} from "@moneymap/contract/cloud";
import { type Access, AccessRefused } from "../data/client";
import type { Member } from "../data/model";

const transport = createConnectTransport({ baseUrl: "/api" });
const accessTokens = createClient(AccessTokenService, transport);
const users = createClient(UserService, transport);
export const households = createClient(HouseholdService, transport);

export const codeOf = (error: unknown) => ConnectError.from(error).code;

// Null when nobody is signed in.
export async function fetchMe(signal: AbortSignal): Promise<GetMeResponse | null> {
  try {
    return await users.getMe({}, { signal });
  } catch (error) {
    if (codeOf(error) === Code.Unauthenticated) return null;
    throw error;
  }
}

const ROLES = { [Role.OWNER]: "owner", [Role.EDITOR]: "editor" } as const;
const toMember = ({ user, role }: MemberMessage): Member => ({
  userId: user?.id ?? "",
  name: user?.name ?? "",
  role: role === Role.OWNER || role === Role.EDITOR ? ROLES[role] : "viewer",
});

// Includes people who left, because old records name them.
export async function fetchPeople(householdId: string, signal: AbortSignal): Promise<Member[]> {
  const { members } = await households.getHousehold({ householdId }, { signal });
  return members.map(toMember);
}

// Tokens last 10 minutes.
export const RENEW_EVERY_MS = 8 * 60_000;
const OFTEN_MS = 5000;
const SELDOM_MS = 64_000;
const LOOK_OFTEN_FOR_MS = 5 * 60_000;

export function accessTo(householdId: string): () => Promise<Access> {
  let last: { access: Access; at: number } | undefined;

  async function ask(): Promise<Access> {
    try {
      const { url, accessToken } = await accessTokens.createAccessToken({ householdId });
      return { url, token: accessToken };
    } catch (error) {
      const code = codeOf(error);
      if (code === Code.Unauthenticated) throw new AccessRefused("signed-out");
      if (code === Code.NotFound) throw new AccessRefused("no-access");
      throw error;
    }
  }

  let lookingSince = 0;
  return async () => {
    // While a home server is offline, apps try it again every few seconds. The cloud isn't asked each time for long,
    // because its free plan limits requests. A server that was just paired or started has an address within a minute.
    const now = Date.now();
    const age = last ? now - last.at : Number.POSITIVE_INFINITY;
    if (age > 2 * SELDOM_MS) lookingSince = now;
    const wait = now - lookingSince < LOOK_OFTEN_FOR_MS ? OFTEN_MS : SELDOM_MS;
    if (!last || age > wait) last = { access: await ask(), at: Date.now() };
    if (!last.access.url) throw new Error("The home server has no address yet");
    return last.access;
  };
}

async function postAuth(path: string, body: object): Promise<unknown> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Signing in or out failed with ${response.status}`);
  return response.json();
}

// Leaves the page. Google sends the person back to it.
export async function signInWithGoogle() {
  const here = window.location.pathname;
  const { url } = (await postAuth("sign-in/social", {
    provider: "google",
    callbackURL: here,
    errorCallbackURL: here,
  })) as { url: string };
  window.location.assign(url);
}

export async function signOut() {
  await postAuth("sign-out", {});
  // Nothing of the household may stay in memory for the next person.
  window.location.assign("/");
}
