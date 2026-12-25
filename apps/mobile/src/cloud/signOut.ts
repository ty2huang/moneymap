import { confirm } from "../ui/confirm";
import { forgetPerson, postAuth } from "./api";

function signOutNow() {
  // Sent with the token, which this phone then forgets. If it doesn't get through, the session just runs out later.
  postAuth("sign-out", {}).catch(() => {});
  forgetPerson();
}

// Works without a connection too. device/unsaved.ts keeps the edits that the home server doesn't have yet.
export function signOut(unsaved = 0) {
  if (!unsaved) return signOutNow();
  confirm({
    title: "Sign out before your changes are saved?",
    text: `This phone keeps ${unsaved === 1 ? "your last change" : `your last ${unsaved} changes`}, encrypted, and saves ${unsaved === 1 ? "it" : "them"} once you sign in here again.`,
    action: "Sign out",
    onConfirm: signOutNow,
  });
}
