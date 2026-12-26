import { fetchMe, kept } from "@moneymap/client/cloud/calls";
import { newsIn } from "@moneymap/client/cloud/me";
import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useQuery } from "@tanstack/react-query";
import { queries } from "../device/queries";
import { toast } from "../ui/toast";
import { forgetPerson, users } from "./api";
import { chooseFrom } from "./chosenHousehold";

const LOOK_FOR_ANSWER_MS = 15_000;

// Undefined until the cloud first answers.
export const useMe = () =>
  useQuery({
    queryKey: ["me"],
    async queryFn({ signal }) {
      const before = queries.getQueryData<GetMeResponse>(["me"]);
      const now = await fetchMe(users, signal);
      if (!now) {
        const { lostEdits } = forgetPerson();
        if (lostEdits) {
          const changes = lostEdits === 1 ? "change" : `${lostEdits} changes`;
          toast(`You’re signed out, and your last ${changes} couldn’t be saved.`, "bad");
        }
        throw new Error("The session has ended");
      }
      chooseFrom(now.households.filter(({ needsInvite }) => !needsInvite));
      if (before)
        for (const { text, isGood } of newsIn(before, now)) toast(text, isGood ? "good" : "info");
      return now;
    },
    ...kept,
    refetchInterval: ({ state: { data } }) =>
      data?.waitingFor.length || data?.households.some(({ needsInvite }) => needsInvite)
        ? LOOK_FOR_ANSWER_MS
        : false,
  });
