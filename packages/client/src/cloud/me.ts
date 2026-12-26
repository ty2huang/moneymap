import type { GetMeResponse } from "@moneymap/contract/cloud";
import type { Linked, Unlinked } from "./devices";

// Whether to call GetMe again after a look at the person's devices. It can have answered before this device was linked, and
// then says that it isn't let in to households. A device that isn't linked any more doesn't need the new answer, because its
// page still shows them.
export const isMeOutdated = (
  me: GetMeResponse | null | undefined,
  before: Linked | Unlinked | undefined,
  now: Linked | Unlinked,
): boolean =>
  now.is === "linked" &&
  (now.isNew ||
    before?.is === "unlinked" ||
    // Another tab may have linked it, or a look that didn't end.
    (!before && !!me?.households.some(({ needsInvite }) => needsInvite)));

export interface News {
  text: string;
  isGood: boolean;
}

// What happened to the person's households since the last look.
export function newsIn(before: GetMeResponse, now: GetMeResponse): News[] {
  const isIn = new Set(now.households.map(({ id }) => id));
  const isLetIn = new Set(now.households.flatMap((one) => (one.needsInvite ? [] : one.id)));
  const wasLetIn = new Set(before.households.flatMap((one) => (one.needsInvite ? [] : one.id)));
  const isWaiting = new Set(now.waitingFor.map(({ id }) => id));
  const lost = before.households
    .filter(({ id }) => !isIn.has(id))
    .map(({ name }) => ({ text: `You’re no longer in ${name}.`, isGood: false }));
  const answered = before.waitingFor.flatMap(({ id, name }): News[] => {
    // They asked on another device, which started another identity.
    if (wasLetIn.has(id)) return [];
    if (isLetIn.has(id)) return [{ text: `You’re now in ${name}.`, isGood: true }];
    if (isWaiting.has(id)) return [];
    return [{ text: `You’re no longer asking to join ${name}.`, isGood: false }];
  });
  return [...lost, ...answered];
}
