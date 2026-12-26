import { exports } from "cloudflare:workers";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type ServiceImpl } from "@connectrpc/connect";
import type { AccessTokenService } from "@moneymap/contract/cloud";
import { signAccessToken } from "../accessTokens";
import { callerKey, databaseKey, envKey } from "./context";
import { deviceOf, statementsOf } from "./linkedDevice";
import { membership, needsInvite } from "./membership";

const webSocketUrl = (address: string) => address && `${address.replace(/^http/, "ws")}/ws`;

export const accessTokenService: Partial<ServiceImpl<typeof AccessTokenService>> = {
  async createAccessToken({ householdId }, { values }) {
    const { id: userId, sessionId, device } = values.get(callerKey)();
    const db = values.get(databaseKey)();
    const roleAt = Date.now();
    // The home server hears of a change just before the database has it. A token with the old role from in between would be
    // newer than what the home server heard, so it would be accepted.
    const { household, role } = await membership(db, userId, householdId, { waitForChange: true });
    // The home server hears of a removed device in the same way.
    if (device && !(await deviceOf(db, sessionId))) {
      throw new ConnectError("the device was removed", Code.Unauthenticated);
    }
    const { serverId } = household;
    const server = exports.HomeServer.getByName(serverId);
    // Finishes the pairing if creating the household stopped after the database had it.
    if (!(await server.confirm(householdId))) {
      throw new ConnectError("the server is for another household", Code.FailedPrecondition);
    }
    const { address, channelKey, people, replacedPeople, checksPeople } = await server.info();
    // Otherwise the first owner that a new computer hears from could be someone else who signed in as them.
    if (!checksPeople && needsInvite(people, userId, device?.identityId)) {
      throw new ConnectError("the last computer didn't know this device", Code.PermissionDenied);
    }
    // Everyone else is up to the home server, which also lets them back in.
    if (device && replacedPeople.get(userId) === device.identityId.toHex()) {
      throw new ConnectError("the person replaced this identity", Code.PermissionDenied);
    }
    const access = { userId, householdId, serverId, role, roleAt, device };
    const [{ token, expiresAt }, statements] = await Promise.all([
      signAccessToken(values.get(envKey)(), access),
      device ? statementsOf(db, device.identityId) : null,
    ]);
    return {
      accessToken: token,
      expiresAt: timestampFromDate(expiresAt),
      url: webSocketUrl(address),
      channelKey,
      ...(statements && { identity: { statements } }),
    };
  },
};
