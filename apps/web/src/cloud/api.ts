import { Code, ConnectError, createClient } from "@connectrpc/connect";
import { createConnectTransport } from "@connectrpc/connect-web";
import {
  AccessTokenService,
  type GetMeResponse,
  HouseholdService,
  UserService,
} from "@moneymap/contract/cloud";

// The cloud refuses longer names.
export const MAX_NAME = 80;

const transport = createConnectTransport({ baseUrl: "/api" });
export const accessTokens = createClient(AccessTokenService, transport);
const users = createClient(UserService, transport);
export const households = createClient(HouseholdService, transport);

export const PATIENT_RETRIES = 3;
// For what a page can't do without. Someone else may change it, so it's asked for again when the person comes back to the
// page.
export const kept = { retry: true, retryDelay: 3000, staleTime: 60_000 } as const;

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
