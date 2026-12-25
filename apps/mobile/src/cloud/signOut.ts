import { confirm } from "../ui/confirm";
import { forgetPerson, postAuth } from "./api";

function signOutNow() {
  // Sent with the token, which this phone then forgets. If it doesn't get through, the session just runs out later.
  postAuth("sign-out", {}).catch(() => {});
  forgetPerson();
}

interface Unsaved {
  count: number;
  // Whether this phone keeps them until the person signs in again.
  isKept: boolean;
}

// Works without a connection too.
export function signOut({ count, isKept }: Unsaved = { count: 0, isKept: true }) {
  if (!count) return signOutNow();
  const [changes, them] = count === 1 ? ["change", "it"] : [`${count} changes`, "them"];
  confirm({
    title: isKept ? "Sign out before your changes are saved?" : "Sign out and lose your changes?",
    text: isKept
      ? `This phone keeps your last ${changes}, encrypted, and saves ${them} once you sign in here again.`
      : `Your last ${changes} didn’t reach your home server, and this phone couldn’t keep ${them}.`,
    action: "Sign out",
    isDanger: !isKept,
    onConfirm: signOutNow,
  });
}
