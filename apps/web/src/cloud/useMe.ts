import { fetchMe, kept } from "@moneymap/client/cloud/calls";
import { newsIn } from "@moneymap/client/cloud/me";
import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "../ui/toast";
import { users } from "./api";

const LOOK_FOR_ANSWER_MS = 15_000;

// Null when nobody is signed in.
export function useMe() {
  const queries = useQueryClient();
  return useQuery({
    queryKey: ["me"],
    async queryFn({ signal }) {
      const before = queries.getQueryData<GetMeResponse | null>(["me"]);
      const now = await fetchMe(users, signal);
      if (before && now) {
        for (const { text, isGood } of newsIn(before, now))
          toast(text, isGood ? "success" : "info");
      }
      return now;
    },
    ...kept,
    refetchInterval: ({ state: { data } }) =>
      data?.waitingFor.length || data?.households.some(({ needsInvite }) => needsInvite)
        ? LOOK_FOR_ANSWER_MS
        : false,
  });
}
