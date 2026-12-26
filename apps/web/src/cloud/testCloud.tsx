import { create, toJson } from "@bufbuild/protobuf";
import type { Linked } from "@moneymap/client/cloud/devices";
import { CheckedIdentity, startIdentity } from "@moneymap/client/identity/identity";
import { testKey } from "@moneymap/client/identity/testKeys";
import type { Household, User } from "@moneymap/contract/cloud";
import { IdentitySchema } from "@moneymap/contract/identity";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";
import { newQueryClient } from "../app/queries";
import { LinkedContext } from "./useDevices";

type Answer = (request: Record<string, unknown>) => unknown;

export const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
export const refusal = (status: number, code: string) => Response.json({ code }, { status });

const untilAborted = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

export const key = testKey(1);
const started = create(IdentitySchema, { statements: [await startIdentity(key)] });
export const identity = new CheckedIdentity(started);
export const thisDevice = { key, trusted: identity };
export const inJson = ({ message }: CheckedIdentity) => toJson(IdentitySchema, message);

// jsdom has none. Here, the page is the only window.
Object.defineProperty(navigator, "locks", {
  value: {
    request: async (_: string, __: LockOptions, use: (lock: object) => unknown) => use({}),
  },
});

export const linkedAnswer = {
  identity: inJson(identity),
  devices: [
    {
      publicKey: base64(key.publicKey),
      name: "Chrome on Linux",
      originalName: "Chrome on Linux",
      kind: "DEVICE_KIND_COMPUTER",
    },
  ],
  isLinked: true,
  sessionId: "session",
};

const usual: Record<string, Answer> = { GetDevices: () => linkedAnswer };

// Unless a test says otherwise.
const added: Record<string, object> = {
  CreateAccessToken: { identity: inJson(identity) },
  GetDevices: { userId: "u_1" },
  GetMe: { sessionId: "session", identityId: base64(identity.id) },
};

// Answers the calls to the cloud's API, by the name of the method.
export function stubCloud(answers: Record<string, Answer>) {
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input), "http://test").pathname;
    const method = path.split("/").slice(-1)[0] ?? "";
    const answer = answers[method] ?? usual[method];
    if (!answer) throw new Error(`No answer for ${path}`);
    const { body } = init ?? {};
    const text = ArrayBuffer.isView(body) ? new TextDecoder().decode(body) : String(body ?? "{}");
    const answered = await Promise.race([answer(JSON.parse(text)), untilAborted(init?.signal)]);
    if (answered instanceof Response) return answered;
    return Response.json({ ...added[method], ...(answered as object) });
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

export const renderWithQueries = (page: ReactNode) =>
  render(<QueryClientProvider client={newQueryClient()}>{page}</QueryClientProvider>);

// For a page on its own.
export const OnLinkedDevice = (props: {
  user: object;
  households?: object[];
  linked?: Partial<Linked>;
  children: ReactNode;
}) => (
  <LinkedContext
    value={{
      user: props.user as User,
      households: (props.households ?? []) as Household[],
      linked: {
        is: "linked",
        sessionId: "session",
        key,
        identity,
        devices: [],
        approvals: [],
        newerIdentityAt: undefined,
        newerIdentityHouseholds: [],
        ownIdentityHouseholds: [],
        isReplaced: false,
        ...props.linked,
      },
    }}
  >
    {props.children}
  </LinkedContext>
);
