import { Code } from "@connectrpc/connect";
import { type GetHouseholdResponse, ServerState } from "@moneymap/contract/cloud";
import { codeOf } from "./calls";
import type { HouseholdDetails } from "./members";
import { needsUpdate } from "./serverStates";

const LOOK_EVERY_MS = 15_000;
const LOOK_EVERY_MS_IN_A_MOVE = 5000;
const LOOK_EVERY_MS_IN_AN_UPDATE = 3000;

export const householdKey = (householdId: string) => ["household", householdId];

// When to ask the cloud about the household again, in milliseconds. isWatched is while a page shows more of it than what
// keeps it from opening.
export function lookAgainIn(
  details: HouseholdDetails | undefined,
  isWatched: boolean,
): number | false {
  const { move, server } = details?.household ?? {};
  if (server?.state === ServerState.UPDATING) return LOOK_EVERY_MS_IN_AN_UPDATE;
  if (move) return LOOK_EVERY_MS_IN_A_MOVE;
  return (isWatched || (server !== undefined && needsUpdate(server))) && LOOK_EVERY_MS;
}

// Signed out, removed or replaced by another identity since the app opened, so it has to look again at who's here.
export const isNoLongerIn = (error: unknown) =>
  [Code.Unauthenticated, Code.NotFound, Code.PermissionDenied].includes(codeOf(error));

const RESTARTING = 2;

// Null if its server wasn't updated between the two.
export function updatedText(
  { household: before }: HouseholdDetails,
  { household: now }: HouseholdDetails,
): string | null {
  const last = before?.server;
  if (last?.state !== ServerState.UPDATING || now?.server?.state !== ServerState.ONLINE) {
    return null;
  }
  // It can already have the new version while it's restarting. If it stays online after that, the update worked.
  if (last.updateStep !== RESTARTING && last.version === now.server.version) return null;
  return `Updated ${now.name}’s server to ${now.server.version}`;
}

type Problems = Partial<Record<Code, string>>;

export interface HouseholdChange {
  save: () => Promise<unknown>;
  // What it changes, to show that while it's being saved.
  expect?: (now: HouseholdDetails) => GetHouseholdResponse;
  // Said instead of the usual reasons for these errors.
  problems?: Problems;
}

const PROBLEMS: Problems = {
  [Code.FailedPrecondition]: "A household needs an owner. Make someone else an owner first.",
  [Code.PermissionDenied]: "Only owners can do that.",
  [Code.NotFound]: "That person isn’t there any more.",
};

// Its message is shown to the person.
export class SaidError extends Error {}

export function whyNotSaved(error: unknown, problems: Problems = {}): string {
  if (error instanceof SaidError) return error.message;
  const code = codeOf(error);
  return (
    problems[code] ??
    PROBLEMS[code] ??
    "That couldn’t be saved. Check your connection and try again."
  );
}

export const UPDATE_PROBLEMS: Problems = {
  [Code.FailedPrecondition]:
    "The server can’t update right now. Check that its computer is on and online.",
};

export function startUpdating(now: HouseholdDetails): HouseholdDetails {
  const { household } = now;
  if (!household?.server) return now;
  const server = { ...household.server, state: ServerState.UPDATING, updateStep: 0 };
  return { ...now, household: { ...household, server } };
}

export const CANCEL_MOVE_PROBLEMS: Problems = {
  [Code.FailedPrecondition]: "It’s too late to cancel. The move is almost done.",
};
