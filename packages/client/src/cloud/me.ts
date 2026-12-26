import type { GetMeResponse } from "@moneymap/contract/cloud";
import { forUpTo } from "../lib/sleep";
import type { Linked, Unlinked } from "./devices";

// After a look at the person's devices. GetMe can have answered before this device was linked, and then says that it isn't let
// in to households. If it isn't linked any more, nothing is waited for, because its page shows the records until then.
export async function updateMe(
  me: GetMeResponse | null | undefined,
  { before, now }: { before: Linked | Unlinked | undefined; now: Linked | Unlinked },
  lookAtMe: () => Promise<void>,
): Promise<void> {
  if (now.is !== "linked") return;
  if (now.isNew || before?.is === "unlinked") await lookAtMe();
  // Another tab may have linked it, or a look that didn't end. But it's more likely that the person really has to get back in,
  // and that page can't wait for as long as GetMe can't be reached.
  else if (!before && me?.households.some(({ needsInvite }) => needsInvite)) {
    await forUpTo(3000, lookAtMe());
  }
}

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
