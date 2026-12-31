import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { expect, test, vi } from "vitest";
import { connect } from "../channel/connection";
import { approveMove } from "./oneOff";

vi.mock("../channel/connection");

function answerWith(message: pb.ServerMessage["message"]) {
  const asked: pb.ClientMessage["message"][] = [];
  vi.mocked(connect).mockImplementation(({ onOpen, onMessage }) => {
    setTimeout(() => onOpen(new Uint8Array([1, 2, 3])));
    return {
      send(bytes) {
        const { requestId, message: request } = fromBinary(pb.ClientMessageSchema, bytes);
        asked.push(request);
        const answer = create(pb.ServerMessageSchema, { requestId, message });
        setTimeout(() => onMessage(toBinary(pb.ServerMessageSchema, answer)));
      },
      close() {},
    };
  });
  return asked;
}

const error = (code: pb.Error_Code) =>
  ({ case: "error", value: create(pb.ErrorSchema, { code }) }) as const;
const prove = async (binding: Uint8Array) => create(pb.DeviceProofSchema, { signature: binding });
const access = { url: "wss://home.example/ws", token: "t", serverKey: new Uint8Array(32), prove };
const send = () => approveMove(access, { moveId: "m_1", code: "ABC234" });

test.each([
  ["approved", { case: "done", value: create(pb.DoneSchema) }],
  ["wrong-code", error(pb.Error_Code.INVALID)],
  ["no-computer", error(pb.Error_Code.UNAVAILABLE)],
  ["no-move", error(pb.Error_Code.NOT_FOUND)],
  ["failed", error(pb.Error_Code.INTERNAL)],
  ["refused", { case: "refused", value: create(pb.RefusedSchema) }],
] as const)("hears that a move is %s", async (outcome, message) => {
  const asked = answerWith(message);
  expect(await send()).toBe(outcome);
  expect(asked).toMatchObject([
    {
      case: "approveMove",
      value: {
        accessToken: "t",
        moveId: "m_1",
        code: "ABC234",
        device: { signature: new Uint8Array([1, 2, 3]) },
      },
    },
  ]);
});

test("doesn’t take another answer for an outcome", async () => {
  answerWith({ case: "welcome", value: create(pb.WelcomeSchema) });
  await expect(send()).rejects.toThrow("welcome");
});
