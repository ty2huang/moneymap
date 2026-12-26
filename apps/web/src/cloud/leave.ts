import { useQueryClient } from "@tanstack/react-query";
import { toast } from "../ui/toast";
import { signOut } from "./api";

export function useLeave() {
  const queries = useQueryClient();
  return async () => {
    try {
      await signOut();
    } catch {
      toast("Couldn’t sign you out. Check your connection and try again.", "error");
      return;
    }
    // Shows the sign-in page already, because leaving this page can take a while or be stopped.
    queries.setQueryData(["me"], null);
  };
}
