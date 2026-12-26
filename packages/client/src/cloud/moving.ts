import { Code } from "@connectrpc/connect";
import { MoveState, type ServerMove } from "@moneymap/contract/cloud";
import { codeOf } from "./calls";

// Of the code that MoneyMap Server shows on the computer that a household is being paired with.
export const PAIRING_CODE_LENGTH = 6;
// After that, the person names the computer without it having been found.
export const PAIRING_LOOKUP_TIMEOUT_MS = 10_000;

const CODE_PROBLEMS: Partial<Record<Code, string>> = {
  [Code.NotFound]: "No computer shows this code. Check it, or use the new one if it changed.",
  [Code.ResourceExhausted]: "That’s too many tries. Wait a minute, then try again.",
};

// Undefined if the error isn't about the code.
export const pairingCodeProblem = (error: unknown): string | undefined =>
  CODE_PROBLEMS[codeOf(error)];

export function whyNotMoved(error: unknown, oldComputer: string): string {
  switch (codeOf(error)) {
    case Code.FailedPrecondition:
      return `The records can’t be copied from ${oldComputer} now. Check that it’s on and has the newest MoneyMap Server.`;
    case Code.Unimplemented:
      return "The new computer has an older MoneyMap Server. Install the newest one on it, then try again.";
    case Code.Unavailable:
      return "MoneyMap Server is being updated on one of the computers. Try again in a few minutes.";
    default:
      return "The move couldn’t be started. Check your connection and try again.";
  }
}

export function moveText({ serverLabel, state }: ServerMove, oldComputer: string): string {
  switch (state) {
    case MoveState.FINISHING:
      return "Almost done.";
    case MoveState.NEW_SERVER_OFFLINE:
      return `${serverLabel} is offline. Turn it on to continue.`;
    case MoveState.OLD_SERVER_UNREACHABLE:
      return `${serverLabel} can’t reach ${oldComputer}. Check that both are on and online.`;
    case MoveState.NEW_SERVER_TOO_OLD:
      return `Install the newest MoneyMap Server on ${serverLabel} to continue.`;
    case MoveState.FAILED:
      return `${serverLabel} couldn’t save the records. Check that its disk has room. It keeps trying.`;
    default:
      return "Copying the records. Nobody can use them until it’s done.";
  }
}
