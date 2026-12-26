import { createConnectTransport } from "@connectrpc/connect-web";
import { ANSWERS_WITHIN_MS, connectCloud } from "@moneymap/client/cloud/calls";
import { CLOUD } from "../device/build";
import { queries } from "../device/queries";
import { letGoOfUnsaved } from "../device/unsaved";
import { clearToasts, toast } from "../ui/toast";
import { endSession, session } from "./session";

const withSession = (headers?: HeadersInit) => {
  const all = new Headers(headers);
  const { token } = session.getState();
  if (token) all.set("Authorization", `Bearer ${token}`);
  return all;
};

export const { accessTokens, devices, households, users } = connectCloud(
  createConnectTransport({
    baseUrl: `${CLOUD}/api`,
    defaultTimeoutMs: ANSWERS_WITHIN_MS,
    fetch: (input, init) =>
      fetch(input, { ...init, credentials: "omit", headers: withSession(init?.headers) }),
  }),
);

export async function postAuth(
  path: string,
  body: object,
): Promise<{ status: number; body: string }> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), ANSWERS_WITHIN_MS);
  try {
    const response = await fetch(`${CLOUD}/api/auth/${path}`, {
      method: "POST",
      credentials: "omit",
      headers: withSession({ "Content-Type": "application/json" }),
      body: JSON.stringify(body),
      signal: abort.signal,
    });
    return { status: response.status, body: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

// Works without a connection too.
export function signOut() {
  // Sent with the token, which this phone then forgets. If it doesn't get through, the session just runs out later.
  postAuth("sign-out", {}).catch(() => {});
  if (forgetPerson().isForgotten) return;
  toast(
    "This phone couldn’t sign you out for good. Restart it, then sign in and out again.",
    "bad",
  );
}

interface Forgotten {
  // Whether the phone also forgot the session for the next start.
  isForgotten: boolean;
  // How many edits were only in memory.
  lostEdits: number;
}

// Nothing of the household may stay in memory or on screen for the next person.
export function forgetPerson(): Forgotten {
  const isForgotten = endSession();
  const lostEdits = letGoOfUnsaved();
  queries.clear();
  clearToasts();
  return { isForgotten, lostEdits };
}

// For when the cloud ended the session, not the person.
export function sessionEnded() {
  const { lostEdits } = forgetPerson();
  if (!lostEdits) return;
  const changes = lostEdits === 1 ? "change" : `${lostEdits} changes`;
  toast(`You’re signed out, and your last ${changes} couldn’t be saved.`, "bad");
}
