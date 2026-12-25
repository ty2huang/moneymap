import { toast } from "../ui/toast";
import { signOut } from "./api";

export async function signOutNow() {
  try {
    await signOut();
  } catch {
    toast("Couldn’t sign you out. Check your connection and try again.", "bad");
  }
}
