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
import type { Member } from "../data/model";

const transport = createConnectTransport({ baseUrl: "/api" });
export const accessTokens = createClient(AccessTokenService, transport);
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
