import { fetchMe } from "@moneymap/client/cloud/calls";
import { useQuery } from "@tanstack/react-query";
import { users } from "../cloud/api";
import { rememberSignedIn, wasSignedIn } from "../cloud/wasSignedIn";

// Until the cloud answers, it's what it was the last time, so that the buttons rarely change in front of the person.
export function useIsSignedIn(): boolean {
  const { data } = useQuery({
    queryKey: ["isSignedIn"],
    async queryFn({ signal }) {
      const isSignedIn = !!(await fetchMe(users, signal))?.user;
      rememberSignedIn(isSignedIn);
      return isSignedIn;
    },
  });
  return data ?? wasSignedIn();
}
