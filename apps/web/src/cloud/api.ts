import { createConnectTransport } from "@connectrpc/connect-web";
import { ANSWERS_WITHIN_MS, connectCloud } from "@moneymap/client/cloud/calls";

// The cloud refuses longer names.
export const MAX_NAME = 80;

export const { accessTokens, devices, households, users } = connectCloud(
  createConnectTransport({ baseUrl: "/api", defaultTimeoutMs: ANSWERS_WITHIN_MS }),
);

async function postAuth(path: string, body: object): Promise<unknown> {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(ANSWERS_WITHIN_MS),
  });
  if (!response.ok) throw new Error(`Signing in or out failed with ${response.status}`);
  return response.json();
}

// The browser's Back button can bring a page back without loading it again.
const untilBack = () =>
  new Promise<void>((resolve) => {
    const onShow = ({ persisted }: PageTransitionEvent) => {
      if (!persisted) return;
      window.removeEventListener("pageshow", onShow);
      resolve();
    };
    window.addEventListener("pageshow", onShow);
  });

// Leaves the page. Google sends the person back to it.
export async function signInWithGoogle() {
  const here = window.location.pathname;
  const { url } = (await postAuth("sign-in/social", {
    provider: "google",
    callbackURL: here,
    errorCallbackURL: here,
  })) as { url: string };
  window.location.assign(url);
  await untilBack();
}

export async function signOut() {
  await postAuth("sign-out", {});
  // Nothing of the household may stay in memory for the next person.
  window.location.assign("/");
  await untilBack();
  window.location.reload();
}
