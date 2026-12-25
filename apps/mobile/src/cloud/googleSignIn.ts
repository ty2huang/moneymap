import * as WebBrowser from "expo-web-browser";
import { createStore } from "zustand/vanilla";
import { APP_ID, CLOUD } from "../device/build";
import { secrets } from "../device/secrets";
import { postAuth } from "./api";
import { challengeOf, newSecret } from "./pkce";
import { setSession } from "./session";

// The steps are in apps/cloud/src/phoneSignIn.ts.

const RETURN_ADDRESS = `${APP_ID}://signed-in`;
// Kept in the keychain, because Android can end this app while the browser is open. It then starts again with the
// address that the browser came back to.
const SECRET = "signing-in";

export const signingIn = createStore<{
  isBusy: boolean;
  // "refused" is by Google or the person, and "unreachable" by the network or the cloud.
  problem: "refused" | "unreachable" | "no-browser" | null;
}>(() => ({ isBusy: false, problem: null }));

// While signInWithGoogle waits for the browser. On Android it stops when someone goes back to the app by themselves, but
// they can still finish in the browser after that.
let isWaiting = false;
export const isInBrowser = () => isWaiting;

export async function signInWithGoogle() {
  const secret = newSecret();
  secrets.set(SECRET, secret);
  signingIn.setState({ isBusy: true, problem: null });
  const query = new URLSearchParams({ app: APP_ID, challenge: challengeOf(secret) });
  let returnedTo: string | undefined;
  isWaiting = true;
  try {
    const address = `${CLOUD}/api/auth/phone/sign-in?${query}`;
    const result = await WebBrowser.openAuthSessionAsync(address, RETURN_ADDRESS);
    if (result.type === "success") returnedTo = result.url;
  } catch {
    signingIn.setState({ problem: "no-browser" });
  } finally {
    isWaiting = false;
  }
  if (returnedTo) await finishSignIn(returnedTo);
  else signingIn.setState({ isBusy: false });
}

export const isReturnAddress = (url: string) => url.startsWith(RETURN_ADDRESS);

// Removing it from the keychain takes a moment.
let used: string | undefined;

export async function finishSignIn(returnedTo: string) {
  const secret = secrets.get(SECRET);
  if (!secret || secret === used) return;
  used = secret;
  secrets.remove(SECRET);
  signingIn.setState({ isBusy: true, problem: null });
  const code = new URL(returnedTo).searchParams.get("code");
  signingIn.setState({
    isBusy: false,
    problem: code ? await tradeForSession(code, secret) : "refused",
  });
}

async function tradeForSession(code: string, secret: string) {
  try {
    const response = await postAuth("phone/session", { code, secret });
    if (response.status === 429 || response.status >= 500) return "unreachable";
    if (!response.ok) return "refused";
    const { token } = (await response.json()) as { token: string };
    setSession(token);
    return null;
  } catch {
    return "unreachable";
  }
}
