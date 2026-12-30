import { createConnectTransport } from "@connectrpc/connect-web";
import { ANSWERS_WITHIN_MS, connectCloud, fetchMe } from "@moneymap/client/cloud/calls";
import { sleep } from "@moneymap/client/lib/sleep";
import { APP_ROOT } from "../app/address";
import { rememberSignedIn } from "./wasSignedIn";

export const { accessTokens, devices, households, users } = connectCloud(
  createConnectTransport({ baseUrl: "/api", defaultTimeoutMs: ANSWERS_WITHIN_MS }),
);

async function postAuth(path: string, body: object): Promise<Response> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ANSWERS_WITHIN_MS),
  });
  if (!response.ok) throw new Error(`Signing in or out failed with ${response.status}`);
  return response;
}

const LEAVES_WITHIN_MS = 5000;

// Leaves the page. Google sends the person back to it. Ends if this page is still there after a while, because the person
// can stop that, or come back with the browser's Back button, which may not load the page again.
export async function signInWithGoogle() {
  const here = window.location.pathname;
  const response = await postAuth("sign-in/social", {
    provider: "google",
    callbackURL: here,
    errorCallbackURL: here,
  });
  const { url }: { url: string } = await response.json();
  window.location.assign(url);
  await sleep(LEAVES_WITHIN_MS);
}

export async function signOut() {
  try {
    await postAuth("sign-out", {});
  } catch (error) {
    // It can have worked although the answer got lost.
    if (await fetchMe(users, AbortSignal.timeout(ANSWERS_WITHIN_MS))) throw error;
  }
  rememberSignedIn(false);
  // Nothing of the household may stay in memory for the next person, who can also press Back.
  window.addEventListener("pageshow", ({ persisted }) => {
    if (persisted) window.location.reload();
  });
  window.location.assign(APP_ROOT);
}
