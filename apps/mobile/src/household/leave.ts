import { confirm } from "../ui/confirm";

interface Unsaved {
  count: number;
  // Whether this phone keeps them until the household is open again.
  isKept: boolean;
}

// Asks before someone closes a household whose computer doesn't have their latest edits yet.
export function leave(
  { count, isKept }: Unsaved,
  household: string,
  how: "Sign out" | "Switch",
  onLeave: () => void,
) {
  if (!count) return onLeave();
  const [changes, them] = count === 1 ? ["change", "it"] : [`${count} changes`, "them"];
  confirm({
    title: isKept ? `${how} before your changes are saved?` : `${how} and lose your changes?`,
    text: isKept
      ? `This phone keeps your last ${changes}, encrypted, and saves ${them} the next time you open ${household} here.`
      : `Your last ${changes} didn’t reach the computer that keeps ${household}, and this phone couldn’t keep ${them}.`,
    action: how,
    isDanger: !isKept,
    onConfirm: onLeave,
  });
}
