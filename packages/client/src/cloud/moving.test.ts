import { create } from "@bufbuild/protobuf";
import type { Client } from "@connectrpc/connect";
import {
  type AccessTokenService,
  CreateAccessTokenResponseSchema,
  GetHouseholdResponseSchema,
  MoveState,
  ServerMoveSchema,
} from "@moneymap/contract/cloud";
import { IdentitySchema } from "@moneymap/contract/identity";
import { bytesToHex } from "@noble/hashes/utils.js";
import { expect, test, vi } from "vitest";
import { approveMove, type MoveApproval } from "../data/oneOff";
import { CheckedIdentity, startIdentity } from "../identity/identity";
import { testKey } from "../identity/testKeys";
import { withPeople } from "./members";
import { approve, moveText, moveToApprove, startCopying } from "./moving";

vi.mock(import("../data/oneOff"), async (original) => ({
  ...(await original()),
  approveMove: vi.fn(),
}));

const move = create(ServerMoveSchema, {
  id: "m_1",
  serverLabel: "New PC",
  state: MoveState.NOT_APPROVED,
});
const key = testKey(1);
const identity = new CheckedIdentity(
  create(IdentitySchema, { statements: [await startIdentity(key)] }),
);
const channelKey = new Uint8Array(32).fill(1);

function type(code: string, known: Uint8Array | null = channelKey) {
  const createAccessToken = async () =>
    create(CreateAccessTokenResponseSchema, {
      url: "wss://home.example/ws",
      accessToken: "t",
      channelKey,
      identity: identity.message,
    });
  const options = {
    householdId: "h_1",
    device: { key, identity },
    accessTokens: { createAccessToken } as unknown as Client<typeof AccessTokenService>,
    servers: { get: () => known && bytesToHex(known), set() {} },
  };
  return approve(options, { move, oldComputer: "Office PC", code });
}

test.each<[MoveApproval, RegExp | null]>([
  ["approved", null],
  ["wrong-code", /not the code/],
  ["no-computer", /^New PC didn’t answer/],
  ["no-move", /cancelled or is already done/],
  ["failed", /^Office PC had a problem/],
  ["refused", /^Office PC didn’t accept this device/],
])("tells an owner that the code was %s", async (outcome, text) => {
  vi.mocked(approveMove).mockResolvedValue(outcome);
  const said = await type("ABC234");
  if (text) {
    expect(said?.text).toMatch(text);
    expect(said?.isWrongCode).toBe(outcome === "wrong-code");
  } else expect(said).toBeNull();
  const request = { moveId: "m_1", code: "ABC234" };
  expect(approveMove).toHaveBeenLastCalledWith(
    expect.objectContaining({ serverKey: channelKey }),
    request,
  );
});

test("only gives the code to the computer that this device knows", async () => {
  vi.mocked(approveMove).mockClear();
  const said = await type("ABC234", new Uint8Array(32).fill(2));
  expect(said?.text).toMatch(/^This device hasn’t opened/);
  expect(approveMove).not.toHaveBeenCalled();
});

test("says that the old computer can’t be reached", async () => {
  vi.mocked(approveMove).mockRejectedValue(new Error("The connection was lost"));
  const said = await type("ABC234");
  expect(said).toEqual({
    text: expect.stringMatching(/^Couldn’t reach Office PC/),
    isWrongCode: false,
  });
});

test("shows that an approved move goes on, unless it already got further", () => {
  const details = (state: MoveState) =>
    withPeople(create(GetHouseholdResponseSchema, { household: { move: { ...move, state } } }));
  const stateAfter = (state: MoveState, moveId = "m_1") =>
    startCopying(details(state), moveId).household?.move?.state;
  expect(stateAfter(MoveState.NOT_APPROVED)).toBe(MoveState.COPYING);
  expect(stateAfter(MoveState.NOT_APPROVED, "m_2")).toBe(MoveState.NOT_APPROVED);
  expect(stateAfter(MoveState.OLD_SERVER_UNREACHABLE)).toBe(MoveState.COPYING);
  expect(stateAfter(MoveState.FINISHING)).toBe(MoveState.FINISHING);
  expect(moveText(move, "Office PC")).toBe(
    "Waiting for an owner to enter the code that New PC shows.",
  );
});

test("a move that’s interrupted while it waits for the code still waits for it", () => {
  const idFor = (state: MoveState, before?: string) => moveToApprove({ ...move, state }, before);
  expect(idFor(MoveState.NOT_APPROVED)).toBe("m_1");
  expect(idFor(MoveState.NOT_APPROVED, "m_0")).toBe("m_1");
  for (const state of [MoveState.OLD_SERVER_UNREACHABLE, MoveState.NEW_SERVER_OFFLINE]) {
    expect(idFor(state, "m_1")).toBe("m_1");
    expect(idFor(state, "m_0")).toBeUndefined();
    expect(idFor(state)).toBeUndefined();
  }
  expect(idFor(MoveState.COPYING, "m_1")).toBeUndefined();
  expect(moveToApprove(undefined, "m_1")).toBeUndefined();
});
