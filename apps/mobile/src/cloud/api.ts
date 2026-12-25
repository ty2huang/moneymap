import { createConnectTransport } from "@connectrpc/connect-web";
import { connectCloud } from "@moneymap/client/cloud/calls";
import { CLOUD } from "../device/build";
import { queries } from "../device/queries";
import { session, setSession } from "./session";

const withSession = (headers?: HeadersInit) => {
  const all = new Headers(headers);
  const { token } = session.getState();
  if (token) all.set("Authorization", `Bearer ${token}`);
  return all;
};

export const { accessTokens, households, users } = connectCloud(
  createConnectTransport({
    baseUrl: `${CLOUD}/api`,
    fetch: (input, init) =>
      fetch(input, { ...init, credentials: "omit", headers: withSession(init?.headers) }),
  }),
);

export async function postAuth(path: string, body: object): Promise<Response> {
  return fetch(`${CLOUD}/api/auth/${path}`, {
    method: "POST",
    credentials: "omit",
    headers: withSession({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
}

export async function signOut() {
  const response = await postAuth("sign-out", {});
  if (!response.ok) throw new Error(`Signing out failed with ${response.status}`);
  forgetPerson();
}

// Nothing of the household may stay in memory for the next person.
export function forgetPerson() {
  setSession(null);
  queries.clear();
}
