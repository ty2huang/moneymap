import { getLinkingURL } from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";
import { createStore } from "zustand/vanilla";
import { APP_ID, CLOUD } from "../device/build";
import { secrets } from "../device/secrets";
import { postAuth } from "./api";
import { challengeOf, newSecret } from "./pkce";
import { beginSession } from "./session";

// The steps are in apps/cloud/src/phoneSignIn.ts.

const RETURN_ADDRESS = `${APP_ID}://signed-in`;
// Kept in the keychain, because Android can end this app while the browser is open.
const SECRET = "signing-in";

type Problem =
  // By Google or the person.
  | "refused"
  // The network or the cloud.
  | "unreachable"
  | "no-browser"
  // The phone couldn't keep something in its keychain.
  | "no-keychain";

export const signingIn = createStore<{ isBusy: boolean; problem: Problem | null }>(() => ({
  isBusy: false,
  problem: null,
}));

// While signInWithGoogle waits for the browser. On Android it stops when someone goes back to the app by themselves, but
// they can still finish in the browser after that.
let isWaiting = false;
export const isInBrowser = () => isWaiting;

export async function signInWithGoogle() {
  const secret = newSecret();
  signingIn.setState({ isBusy: true, problem: null });
  try {
    secrets.set(SECRET, secret);
  } catch (error) {
    console.error("Couldn't start signing in", error);
    signingIn.setState({ isBusy: false, problem: "no-keychain" });
    return;
  }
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

// Null for an address that isn't from the cloud. Other apps can open any.
function answerIn(address: string): { code: string | null } | null {
  try {
    const { searchParams } = new URL(address);
    const code = searchParams.get("code");
    return code || searchParams.has("error") ? { code } : null;
  } catch {
    return null;
  }
}

let isFinishing = false;

// The app can get an address more than once, and from other apps. Only the first one that comes back for a secret counts.
export async function finishSignIn(returnedTo: string) {
  const answer = answerIn(returnedTo);
  if (!answer) {
    if (!isFinishing) signingIn.setState({ isBusy: false });
    return;
  }
  let secret: string | null;
  try {
    secret = secrets.get(SECRET);
    if (!secret) {
      if (!isFinishing) signingIn.setState({ isBusy: false });
      return;
    }
    secrets.remove(SECRET);
  } catch (error) {
    console.error("Couldn't finish signing in", error);
    signingIn.setState({ isBusy: false, problem: "no-keychain" });
    return;
  }
  isFinishing = true;
  signingIn.setState({ isBusy: true, problem: null });
  const problem = answer.code ? await tradeForSession(answer.code, secret) : "refused";
  isFinishing = false;
  signingIn.setState({ isBusy: false, problem });
}

async function tradeForSession(code: string, secret: string): Promise<Problem | null> {
  let token: string;
  try {
    const { status, body } = await postAuth("phone/session", { code, secret });
    if (status === 429 || status >= 500) return "unreachable";
    if (status !== 200) return "refused";
    ({ token } = JSON.parse(body) as { token: string });
  } catch {
    return "unreachable";
  }
  try {
    beginSession(token);
    return null;
  } catch (error) {
    console.error("Couldn't keep the session", error);
    return "no-keychain";
  }
}

// When Android ended the app while the browser was open, it starts the app again as if from its icon. The address only
// comes right after that, and Expo Router doesn't see it.
export function resumeSignIn() {
  const address = Platform.OS === "android" ? getLinkingURL() : null;
  if (address && isReturnAddress(address)) void finishSignIn(address);
}
