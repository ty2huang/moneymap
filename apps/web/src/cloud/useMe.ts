import { fetchMe, kept } from "@moneymap/client/cloud/calls";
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
      if (before && now) sayWhatChanged(before, now);
      return now;
    },
    ...kept,
    refetchInterval: ({ state }) => (state.data?.waitingFor.length ? LOOK_FOR_ANSWER_MS : false),
  });
}

function sayWhatChanged(before: GetMeResponse, now: GetMeResponse) {
  const isIn = new Set(now.households.map(({ id }) => id));
  const isWaiting = new Set(now.waitingFor.map(({ id }) => id));
  for (const { id, name } of before.households) {
    if (!isIn.has(id)) toast(`You’re no longer in ${name}.`, "info");
  }
  for (const { id, name } of before.waitingFor) {
    if (isIn.has(id)) toast(`You’re now in ${name}.`);
    else if (!isWaiting.has(id)) toast(`You’re no longer asking to join ${name}.`, "info");
  }
}
