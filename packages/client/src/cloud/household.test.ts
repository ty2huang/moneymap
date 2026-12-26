import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { GetHouseholdResponseSchema, ServerState } from "@moneymap/contract/cloud";
import { expect, test } from "vitest";
import { PROTOCOL } from "../data/client";
import { lookAgainIn, SaidError, startUpdating, updatedText, whyNotSaved } from "./household";
import { withPeople } from "./members";

const withServer = (state: ServerState, version: string, updateStep = 0) =>
  withPeople(
    create(GetHouseholdResponseSchema, {
      household: {
        name: "The Lees",
        server: {
          state,
          version,
          updateStep,
          protocol: PROTOCOL,
          channelKey: new Uint8Array(32),
        },
      },
    }),
  );
const { ONLINE, UPDATING, UPDATE_FAILED } = ServerState;

test("says once the server is updated", () => {
  const updating = withServer(UPDATING, "0.3.0", 1);
  expect(updatedText(updating, withServer(ONLINE, "0.4.0"))).toBe(
    "Updated The Lees’s server to 0.4.0",
  );
  expect(updatedText(updating, withServer(ONLINE, "0.3.0"))).toBeNull();
  expect(updatedText(updating, withServer(UPDATE_FAILED, "0.3.0"))).toBeNull();
  // It already says the new version while it restarts.
  expect(updatedText(withServer(UPDATING, "0.4.0", 2), withServer(ONLINE, "0.4.0"))).toMatch(
    /Updated/,
  );
  expect(updatedText(withServer(ONLINE, "0.3.0"), withServer(ONLINE, "0.4.0"))).toBeNull();
});

test("asks again sooner while something goes on", () => {
  const idle = withServer(ONLINE, "0.3.0");
  expect(lookAgainIn(idle, false)).toBe(false);
  const watched = Number(lookAgainIn(idle, true));
  expect(watched).toBeGreaterThan(Number(lookAgainIn(startUpdating(idle), false)));
});

test("gives the closest reason that something wasn't saved", () => {
  const missing = new ConnectError("", Code.NotFound);
  expect(whyNotSaved(missing)).toMatch(/isn’t there/);
  expect(whyNotSaved(missing, { [Code.NotFound]: "Theirs" })).toBe("Theirs");
  expect(whyNotSaved(new SaidError("Said"))).toBe("Said");
  expect(whyNotSaved(new Error("a bug"))).toMatch(/Check your connection/);
});
