import { unsavedAtRisk } from "../device/unsaved";
import { confirm } from "../ui/confirm";

interface Unsaved {
  count: number;
  // How many of them this phone can't keep until the household is open again.
  atRisk: number;
}

// For before something that takes this phone out of the household that's open, about how many edits are lost with it.
// Undefined if none are.
export function losingText(count = unsavedAtRisk()): string | undefined {
  if (!count) return;
  const changes = count === 1 ? "change isn’t" : `${count} changes aren’t`;
  return `Your last ${changes} saved yet, and will be lost.`;
}

// Asks before someone closes a household whose computer doesn't have their latest edits yet.
export function leave(
  { count, atRisk }: Unsaved,
  household: string,
  how: "Sign out" | "Switch",
  onLeave: () => void,
) {
  if (!count) return onLeave();
  const isKept = !atRisk;
  const shown = atRisk || count;
  const [changes, them] = shown === 1 ? ["change", "it"] : [`${shown} changes`, "them"];
  confirm({
    title: isKept ? `${how} before your changes are saved?` : `${how} and lose your changes?`,
    text: isKept
      ? `This phone keeps your last ${changes} encrypted. When you open ${household} here again, MoneyMap will retry ${them} or ask you to review ${them}.`
      : `Your last ${changes} didn’t reach the computer that keeps ${household}, and this phone couldn’t keep ${them}.`,
    action: how,
    isDanger: !isKept,
    onConfirm: onLeave,
  });
}
