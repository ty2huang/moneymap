import { create, fromBinary, toBinary } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { equalBytes } from "@noble/curves/utils.js";
import { concatBytes, utf8ToBytes } from "@noble/hashes/utils.js";
import { connect } from "../channel/connection";
import { confirmationOf, start } from "../identity/cpace";
import { type Access, PROTOCOL } from "./client";

// Connections to a home server for one thing, without opening the household.

type Sent = pb.ClientMessage["message"];
type Received = pb.ServerMessage["message"];

interface Conversation {
  // Rejects if the connection is lost first.
  say: (message: Sent) => Promise<Received>;
  binding: Uint8Array;
}

type OpenSocket = (url: string) => WebSocket;

// The server ends connections like these within 30 seconds, and starting one can take 15. An answer after this isn't coming.
const LASTS_MS = 45_000;

function converse<T>(
  access: Access,
  talk: (conversation: Conversation) => Promise<T>,
  openSocket?: OpenSocket,
): Promise<T> {
  return new Promise((resolve, reject) => {
    let requestId = 0;
    let onAnswer: ((answer: Received) => void) | undefined;
    const fail = (error: Error) => {
      clearTimeout(timeout);
      connection.close();
      reject(error);
    };
    const connection = connect({
      url: access.url,
      serverKey: access.serverKey,
      openSocket,
      onOpen(binding) {
        if (!binding) return fail(new Error("The connection isn't encrypted"));
        const say = (message: Sent) =>
          new Promise<Received>((answered) => {
            onAnswer = answered;
            const sent = create(pb.ClientMessageSchema, { requestId: ++requestId, message });
            connection.send(toBinary(pb.ClientMessageSchema, sent));
          });
        talk({ say, binding }).then((result) => {
          clearTimeout(timeout);
          connection.close();
          resolve(result);
        }, fail);
      },
      onMessage(bytes) {
        const answer = fromBinary(pb.ServerMessageSchema, bytes);
        if (answer.requestId === requestId) onAnswer?.(answer.message);
      },
      onClose: () => fail(new Error("The connection was lost")),
    });
    // After connect, which throws if the address is wrong.
    const timeout = setTimeout(() => fail(new Error("The server took too long")), LASTS_MS);
  });
}

async function proofFor({ prove }: Access, binding: Uint8Array): Promise<pb.DeviceProof> {
  if (!prove) throw new Error("This device has no key");
  return prove(binding);
}

// Has a home server hear of the newest list of the person's devices, so that it stops letting in one that was removed.
export const showDevices = (access: Access, appVersion: string, openSocket?: OpenSocket) =>
  converse(
    access,
    async ({ say, binding }) => {
      const device = await proofFor(access, binding);
      const hello = { accessToken: access.token, appVersion, protocol: PROTOCOL, device };
      const answer = await say({ case: "hello", value: create(pb.HelloSchema, hello) });
      return answer.case === "welcome";
    },
    openSocket,
  );

export type Recovered = "recovered" | "wrong-code" | "no-code" | "refused" | "moving";

// Lets an owner back in who lost all their devices, with the code that MoneyMap Server shows on the home computer.
export const recover = (
  access: Access,
  { code, personName }: { code: string; personName: string },
  openSocket?: OpenSocket,
) =>
  converse(
    access,
    async ({ say, binding }): Promise<Recovered> => {
      const about = concatBytes(utf8ToBytes("moneymap-recover\n"), binding);
      const started = start(code, { starter: "app", answerer: "server", about });
      const request = {
        accessToken: access.token,
        device: await proofFor(access, binding),
        cpace: started.message,
        personName: nameToShow(personName),
      };
      const answer = await say({
        case: "recover",
        value: create(pb.RecoverRequestSchema, request),
      });
      if (answer.case !== "recover") return problemOf(answer);
      const key = started.finish(answer.value.cpace);
      if (!equalBytes(confirmationOf(key, "server"), answer.value.confirmation)) {
        return "wrong-code";
      }
      const last = create(pb.FinishRecoveryRequestSchema, {
        confirmation: confirmationOf(key, "app"),
      });
      const done = await say({ case: "finishRecovery", value: last });
      return done.case === "done" ? "recovered" : problemOf(done);
    },
    openSocket,
  );

function problemOf(answer: Received): Recovered {
  if (answer.case === "refused") {
    return answer.value.reason === pb.Refused_Reason.BUSY ? "moving" : "refused";
  }
  if (answer.case === "error" && answer.value.code === pb.Error_Code.NOT_FOUND) return "no-code";
  throw new Error(`The server answered with ${answer.case}`);
}

export type MoveApproval =
  | "approved"
  | "wrong-code"
  // The new computer didn't try the code.
  | "no-computer"
  | "no-move"
  | "failed"
  | "refused";

// Has the household's computer send its records to the one that shows this code. It answers once that one has tried the code.
export const approveMove = (
  access: Access,
  { moveId, code }: { moveId: string; code: string },
  openSocket?: OpenSocket,
) =>
  converse(
    access,
    async ({ say, binding }): Promise<MoveApproval> => {
      const device = await proofFor(access, binding);
      const request = { accessToken: access.token, device, moveId, code };
      const answer = await say({
        case: "approveMove",
        value: create(pb.ApproveMoveRequestSchema, request),
      });
      if (answer.case === "done") return "approved";
      if (answer.case === "refused") return "refused";
      const outcome = answer.case === "error" && APPROVAL_ERRORS[answer.value.code];
      if (!outcome) throw new Error(`The server answered with ${answer.case}`);
      return outcome;
    },
    openSocket,
  );

const APPROVAL_ERRORS: Partial<Record<pb.Error_Code, MoveApproval>> = {
  [pb.Error_Code.INVALID]: "wrong-code",
  [pb.Error_Code.UNAVAILABLE]: "no-computer",
  [pb.Error_Code.NOT_FOUND]: "no-move",
  [pb.Error_Code.INTERNAL]: "failed",
};

const MAX_NAME_BYTES = 200;

// The server refuses names that are empty, too long or have control characters.
function nameToShow(name: string): string {
  let shown = name.replace(/\p{Cc}/gu, " ").trim() || "An owner";
  while (utf8ToBytes(shown).length > MAX_NAME_BYTES)
    shown = Array.from(shown).slice(0, -1).join("");
  return shown;
}
