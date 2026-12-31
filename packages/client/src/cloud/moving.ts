import { Code } from "@connectrpc/connect";
import { MoveState, type ServerMove } from "@moneymap/contract/cloud";
import { AccessRefused } from "../data/client";
import { approveMove, type MoveApproval } from "../data/oneOff";
import { type AccessOptions, HouseholdAccess } from "./access";
import { codeOf } from "./calls";
import type { HouseholdDetails } from "./members";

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
    case MoveState.NOT_APPROVED:
      return `Waiting for an owner to enter the code that ${serverLabel} shows.`;
    case MoveState.FAILED:
      return `${serverLabel} couldn’t save the records. Check that its disk has room. It keeps trying.`;
    default:
      return "Copying the records. Nobody can use them until it’s done.";
  }
}

export const MOVE_CODE_LENGTH = 6;

// One of the computers can't be reached, maybe only for a moment. A code that the new one shows stays the same.
const isInterrupted = ({ state }: ServerMove) =>
  state === MoveState.NEW_SERVER_OFFLINE || state === MoveState.OLD_SERVER_UNREACHABLE;

// The id of the move that an owner enters a code for, if any. before is what this gave the last time, so that what they
// typed can stay while the move is interrupted.
export function moveToApprove(
  move: ServerMove | undefined,
  before: string | undefined,
): string | undefined {
  if (move?.state === MoveState.NOT_APPROVED) return move.id;
  return move && isInterrupted(move) && move.id === before ? before : undefined;
}

// These are for owners while the state is NOT_APPROVED. The first is beside where they enter the code, and the second where
// the household can't be opened.
export const seeCodeText = ({ serverLabel }: ServerMove) =>
  `Open MoneyMap Server on ${serverLabel} to see its code.`;
export const howToApprove = ({ serverLabel }: ServerMove) =>
  `To go on, choose “Manage household” and enter the code that ${serverLabel} shows.`;

interface TypedCode {
  move: ServerMove;
  oldComputer: string;
  code: string;
}

interface NotApproved {
  text: string;
  isWrongCode: boolean;
}

// Lets the records go to the computer that shows this code. Gives what to tell the person if that didn't work, or null.
export async function approve(
  options: AccessOptions,
  { move, oldComputer, code }: TypedCode,
): Promise<NotApproved | null> {
  const failed = (text: string) => ({ text, isWrongCode: false });
  try {
    const access = await new HouseholdAccess(options).get({ isRefused: false });
    const outcome = await approveMove(access, { moveId: move.id, code });
    if (outcome === "approved") return null;
    const text = whyNotApproved(outcome, move, oldComputer);
    return { text, isWrongCode: outcome === "wrong-code" };
  } catch (error) {
    if (!(error instanceof AccessRefused)) {
      return failed(`Couldn’t reach ${oldComputer}. Check that it’s on, and that you’re online.`);
    }
    return failed(
      error.refusal === "server-changed"
        ? `This device hasn’t opened the household on ${oldComputer} yet. Use one that has, or cancel the move and open it here first.`
        : whyNotApproved("refused", move, oldComputer),
    );
  }
}

// What the cloud says once it hears that this move was approved.
export function startCopying(now: HouseholdDetails, moveId: string): HouseholdDetails {
  const { household } = now;
  if (household?.move?.id !== moveId || !moveToApprove(household.move, moveId)) return now;
  const move = { ...household.move, state: MoveState.COPYING };
  return { ...now, household: { ...household, move } };
}

function whyNotApproved(
  outcome: Exclude<MoveApproval, "approved">,
  { serverLabel }: ServerMove,
  oldComputer: string,
): string {
  switch (outcome) {
    case "wrong-code":
      return "That’s not the code it shows. Check it and try again.";
    case "no-computer":
      return `${serverLabel} didn’t answer. Check that it’s on and shows a code, then try again.`;
    case "no-move":
      return "This move was cancelled or is already done.";
    case "failed":
      return `${oldComputer} had a problem. Check that its disk has room, then try again.`;
    case "refused":
      return `${oldComputer} didn’t accept this device. Use one that you’ve opened the household on.`;
  }
}
