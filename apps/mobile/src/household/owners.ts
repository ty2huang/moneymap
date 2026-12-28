import type { Member } from "@moneymap/client/data/model";
import { firstName } from "@moneymap/client/lib/words";
import type { Option } from "../ui/Sheet";

// In a form, where it's an account's or asset's owner.
const JOINT = "";

export function ownerText(ownerId: string | null, people: readonly Member[]): string {
  if (!ownerId) return "Joint";
  const owner = people.find((p) => p.userId === ownerId);
  return owner ? firstName(owner) : "Former member";
}

// Everyone who's in the household, and whoever owns it now.
export function ownerOptions(
  people: readonly Member[],
  ownerId: string | null,
  canBeJoint = true,
): Option[] {
  const owners = people.filter((p) => !p.hasLeft || p.userId === ownerId);
  const isGone = ownerId && !owners.some((p) => p.userId === ownerId);
  return [
    ...(canBeJoint ? [{ key: JOINT, label: "Joint (shared)" }] : []),
    ...owners.map(({ userId, name }) => ({ key: userId, label: name })),
    ...(isGone ? [{ key: ownerId, label: "Former member" }] : []),
  ];
}
