import { create } from "@bufbuild/protobuf";
import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import type { HomeServer, JoinRequest } from "@moneymap/contract/cloud";
import * as pb from "@moneymap/contract/home";
import type { HouseholdClient } from "../data/client";
import type { Role } from "../data/model";
import { inviteKeyOf, inviteLink, newInviteSecret } from "../identity/invite";
import { fmtDate, todayISO } from "../lib/dates";
import type { connectCloud } from "./calls";
import { SaidError } from "./household";
import { ROLE_MESSAGES } from "./members";
import { blocksRecords, isServerOnline } from "./serverStates";

// The household's computer checks each invite itself, so these need it and not only the cloud.

export interface Invite {
  key: Uint8Array;
  link: string;
  // Such as "Dec 28".
  lastDay: string;
}

interface Where {
  households: ReturnType<typeof connectCloud>["households"];
  householdId: string;
  // Null while the household's computer can't be reached.
  client: HouseholdClient | null;
}

const reached = (client: HouseholdClient | null): HouseholdClient => {
  if (!client) throw new Error("The household's computer can't be reached");
  return client;
};

// When the person can invite people or let them in, for after "You can" and its like, while the app isn't connected to
// this server. whenOpen is for one that's online and new enough.
export function whenInvitesWork(server: HomeServer, whenOpen: string): string {
  if (blocksRecords(server)) {
    return "once the household’s computer is updated";
  }
  return isServerOnline(server) ? whenOpen : "once the household’s computer is online";
}

// origin is the web app's.
export async function makeInvite(
  { households, householdId, client }: Where,
  origin: string,
): Promise<Invite> {
  const secret = newInviteSecret();
  const key = inviteKeyOf(secret);
  const value = create(pb.CreateInviteRequestSchema, { key });
  const answer = await reached(client).ask({ case: "createInvite", value });
  if (answer.case !== "done") throw new Error(`The server answered with ${answer.case}`);
  const { expiresAt } = await households.createInvite({ householdId, key });
  const lastDay = expiresAt ? todayISO(timestampDate(expiresAt)) : todayISO();
  return {
    key,
    link: inviteLink(origin, secret),
    lastDay: fmtDate(lastDay, { month: "short", day: "numeric" }),
  };
}

// Has the household's computer remember who this is, from the invite and not from what the cloud says.
async function letIn(
  client: HouseholdClient,
  { user, identity, inviteKey, signature, askedAt }: JoinRequest,
) {
  if (!user || !identity || !askedAt) throw new Error("The request isn't complete");
  const value = create(pb.AdmitPersonRequestSchema, {
    userId: user.id,
    identity,
    inviteKey,
    signature,
    askedAt,
  });
  const answer = await client.ask({ case: "admitPerson", value });
  const { NOT_FOUND, INVALID } = pb.Error_Code;
  if (answer.case === "error" && [NOT_FOUND, INVALID].includes(answer.value.code)) {
    throw new SaidError("This link can’t be used any more. Decline it, and send a new one.");
  }
  if (answer.case !== "done") throw new Error(`The server answered with ${answer.case}`);
}

// When admit fails with Code.NotFound.
export const goneText = ({ user, currentRole }: JoinRequest): string =>
  currentRole
    ? `${user?.name}’s request was answered or taken back already.`
    : `${user?.name} isn’t asking to join any more.`;

export async function admit(
  { households, householdId, client }: Where,
  request: JoinRequest,
  role: Role,
): Promise<void> {
  const computer = reached(client);
  const userId = request.user?.id;
  if (!userId) throw new Error("The request isn't complete");
  // The computer would let in whoever sent it, also after the person said on another device that it wasn't them.
  const { joinRequests } = await households.getHousehold({ householdId });
  const latest = joinRequests.find((one) => one.user?.id === userId);
  if (latest) await letIn(computer, latest);
  // Of someone whom the computer let back in already, it isn't listed. If it's gone instead, the cloud says so.
  else if (!request.currentRole) throw new ConnectError("the request was withdrawn", Code.NotFound);
  const { signature } = latest ?? request;
  await households.admitMember({ householdId, userId, role: ROLE_MESSAGES[role], signature });
}
