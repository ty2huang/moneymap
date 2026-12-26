import { create } from "@bufbuild/protobuf";
import { householdKey } from "@moneymap/client/cloud/household";
import { withPeople } from "@moneymap/client/cloud/members";
import { type HouseholdClient, PROTOCOL } from "@moneymap/client/data/client";
import { GetHouseholdResponseSchema, ServerState } from "@moneymap/contract/cloud";
import { expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { queries } from "../device/queries";
import { retryOnceUpdated } from "./useRetryOnceUpdated";

vi.mock("../device/queries", async () => {
  const { QueryClient } = await import("@tanstack/react-query");
  return { queries: new QueryClient() };
});

const say = (protocol: number, state = ServerState.ONLINE) =>
  queries.setQueryData(
    householdKey("home"),
    withPeople(
      create(GetHouseholdResponseSchema, {
        household: { server: { state, protocol, channelKey: new Uint8Array(32) } },
      }),
    ),
  );

function fakeClient(refusal: "server-too-old" | null) {
  const store = createStore<{ refusal: string | null }>(() => ({ refusal }));
  const retry = vi.fn(() => store.setState({ refusal: null }));
  return { store, retry, client: { store, retry } as unknown as HouseholdClient };
}

test("tries again once, when the server is updated and online", () => {
  say(1);
  const { client, retry, store } = fakeClient("server-too-old");
  const stop = retryOnceUpdated("home", client);
  say(PROTOCOL, ServerState.UPDATING);
  expect(retry).not.toHaveBeenCalled();
  say(PROTOCOL);
  expect(retry).toHaveBeenCalledTimes(1);
  // It's still refused, so the cloud must be wrong about it.
  store.setState({ refusal: "server-too-old" });
  expect(retry).toHaveBeenCalledTimes(1);
  stop();
});

test("tries again when it's only refused after the update", () => {
  say(1);
  const { client, retry, store } = fakeClient(null);
  const stop = retryOnceUpdated("home", client);
  say(PROTOCOL);
  store.setState({ refusal: "server-too-old" });
  expect(retry).toHaveBeenCalledTimes(1);
  stop();
});
