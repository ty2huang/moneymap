import { createConnectTransport } from "@connectrpc/connect-web";
import { connectCloud } from "@moneymap/client/cloud/calls";
import { CLOUD } from "../device/build";
import { queries } from "../device/queries";
import { clearToasts } from "../ui/toast";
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

// Nothing of the household may stay in memory or on screen for the next person.
export function forgetPerson() {
  setSession(null);
  queries.clear();
  clearToasts();
}
