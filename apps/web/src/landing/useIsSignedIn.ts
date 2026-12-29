import { fetchMe } from "@moneymap/client/cloud/calls";
import { useQuery } from "@tanstack/react-query";
import { users } from "../cloud/api";

const KEY = "moneymap.wasSignedIn";

// Some browsers throw when storage is blocked, and this page works without it.
function recall() {
  try {
    return localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}
function remember(isSignedIn: boolean) {
  try {
    localStorage.setItem(KEY, String(isSignedIn));
  } catch {}
}

// Until the cloud answers, it's what it was the last time, so that the buttons rarely change in front of the person.
export function useIsSignedIn(): boolean {
  const { data } = useQuery({
    queryKey: ["isSignedIn"],
    async queryFn({ signal }) {
      const isSignedIn = !!(await fetchMe(users, signal))?.user;
      remember(isSignedIn);
      return isSignedIn;
    },
  });
  return data ?? recall();
}
