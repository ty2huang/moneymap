import type { GetMeResponse } from "@moneymap/contract/cloud";
import { isSameKey, type Linked, type Unlinked } from "./devices";

// Whether GetMe answered before this device was linked, or for an earlier identity. Then what it says about being let in to
// households is wrong.
export const isMeOutdated = (me: GetMeResponse, now: Linked | Unlinked) =>
  now.is === "linked" && !isSameKey(me.identityId, now.identity.id);

export interface News {
  text: string;
  isGood: boolean;
}

// What happened to the person's households since the last look.
export function newsIn(before: GetMeResponse, now: GetMeResponse): News[] {
  const isIn = new Set(now.households.map(({ id }) => id));
  const isLetIn = new Set(now.households.flatMap((one) => (one.needsInvite ? [] : one.id)));
  const wasLetIn = new Set(before.households.flatMap((one) => (one.needsInvite ? [] : one.id)));
  // Otherwise another identity can have been let in all along.
  const isSameIdentity = isSameKey(before.identityId, now.identityId);
  const isWaiting = new Set(now.waitingFor.map(({ id }) => id));
  const left = before.households.filter(({ id }) => !isIn.has(id));
  const lost = left.map(({ name }) => ({ text: `You’re no longer in ${name}.`, isGood: false }));
  const hasLeft = new Set(left.map(({ id }) => id));
  const answered = before.waitingFor.flatMap(({ id, name }): News[] => {
    if (hasLeft.has(id)) return [];
    // They asked on another device, which started another identity.
    if (wasLetIn.has(id)) return [];
    if (isLetIn.has(id)) {
      return isSameIdentity ? [{ text: `You’re now in ${name}.`, isGood: true }] : [];
    }
    // A device that isn't linked can't tell if they were let in.
    if (isWaiting.has(id) || (isIn.has(id) && !now.identityId.length)) return [];
    return [{ text: `You’re no longer asking to join ${name}.`, isGood: false }];
  });
  return [...lost, ...answered];
}
