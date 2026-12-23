import { exports } from "cloudflare:workers";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type ServiceImpl } from "@connectrpc/connect";
import type { AccessTokenService } from "@moneymap/contract/cloud";
import { signAccessToken } from "../accessTokens";
import { callerKey, databaseKey, envKey } from "./context";
import { membership } from "./membership";

const webSocketUrl = (address: string) => address && `${address.replace(/^http/, "ws")}/ws`;

export const accessTokenService: Partial<ServiceImpl<typeof AccessTokenService>> = {
  async createAccessToken({ householdId }, { values }) {
    const userId = values.get(callerKey)().id;
    const db = values.get(databaseKey)();
    const roleAt = Date.now();
    // The home server hears of a change just before the database has it. A token with the old role from in between would be
    // newer than what the home server heard, so it would be accepted.
    const { household, role } = await membership(db, userId, householdId, { waitForChange: true });
    const { serverId } = household;
    const server = exports.HomeServer.getByName(serverId);
    // Finishes the pairing if creating the household stopped after the database had it.
    if (!(await server.confirm(householdId))) {
      throw new ConnectError("the server is for another household", Code.FailedPrecondition);
    }
    const access = { userId, householdId, serverId, role, roleAt };
    const [{ address, channelKey }, { token, expiresAt }] = await Promise.all([
      server.info(),
      signAccessToken(values.get(envKey)(), access),
    ]);
    return {
      accessToken: token,
      expiresAt: timestampFromDate(expiresAt),
      url: webSocketUrl(address),
      channelKey,
    };
  },
};
