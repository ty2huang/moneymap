import { type HomeServer, ServerState } from "@moneymap/contract/cloud";
import { isTooOld } from "../data/client";

export const isServerOnline = ({ state }: HomeServer) =>
  state === ServerState.ONLINE || state === ServerState.UPDATE_FAILED;

// Whether it's too old for this app to open the household. The oldest ones have no key to encrypt to.
export const needsUpdate = ({ protocol, channelKey }: HomeServer) =>
  isTooOld(protocol) || !channelKey.length;

export const hasNewer = ({ version, latestVersion }: HomeServer) =>
  latestVersion.localeCompare(version, "en", { numeric: true }) > 0;

// What keeps the household from opening, for the switcher.
export function issueOf(server: HomeServer): string | null {
  if (server.state === ServerState.UPDATING) return "Updating";
  if (!isServerOnline(server)) return "Offline";
  return needsUpdate(server) ? "Outdated" : null;
}
