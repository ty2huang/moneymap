import { type HomeServer, type Household, ServerState } from "@moneymap/contract/cloud";
import { isTooOld } from "../data/client";

export const isServerOnline = ({ state }: HomeServer) =>
  state === ServerState.ONLINE || state === ServerState.UPDATE_FAILED;

// Whether it's too old for this app to open the household. The oldest ones have no key to encrypt to.
export const needsUpdate = ({ protocol, channelKey }: HomeServer) =>
  isTooOld(protocol) || !channelKey.length;

// Whether the household can't be opened because its server is updating, or has to. While it's offline, that comes first.
export const blocksRecords = (server: HomeServer) =>
  server.state === ServerState.UPDATING || (isServerOnline(server) && needsUpdate(server));

export const hasNewer = ({ version, latestVersion }: HomeServer) =>
  latestVersion.localeCompare(version, "en", { numeric: true }) > 0;

// What keeps the household from opening, for the switcher.
export function issueOf(server: HomeServer): string | null {
  if (server.state === ServerState.UPDATING) return "Updating";
  if (!isServerOnline(server)) return "Offline";
  return needsUpdate(server) ? "Outdated" : null;
}

// Whether an owner can have it installed from an app.
export const canUpdateNow = ({ server, move }: Household) =>
  server !== undefined &&
  !move &&
  isServerOnline(server) &&
  server.canUpdate &&
  (server.state === ServerState.UPDATE_FAILED || needsUpdate(server) || hasNewer(server));

// For after its version. Null if there's nothing to say about it.
export function versionNote(server: HomeServer): { text: string; isLate: boolean } | null {
  const { state, latestVersion } = server;
  const isInstalling = state === ServerState.UPDATING;
  if (state === ServerState.UPDATE_FAILED) return { text: "update failed", isLate: true };
  if (hasNewer(server) && (isInstalling || isServerOnline(server))) {
    return {
      text: `${latestVersion} is ${isInstalling ? "being installed" : "ready"}`,
      isLate: false,
    };
  }
  const isNewest = latestVersion && isServerOnline(server) && !needsUpdate(server);
  return isNewest ? { text: "up to date", isLate: false } : null;
}

// What an update does, in the order of HomeServer.updateStep.
export const updateSteps = ({ latestVersion }: HomeServer): string[] => [
  "Back up the records",
  // It isn't known until the server has looked.
  latestVersion ? `Install version ${latestVersion}` : "Install the new version",
  "Restart MoneyMap Server",
];
