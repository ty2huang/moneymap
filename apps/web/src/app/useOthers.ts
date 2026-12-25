import type { Member } from "@moneymap/client/data/model";
import type { Viewer } from "@moneymap/client/data/presence";
import { useMemo } from "react";
import { useStore } from "zustand";
import { useHousehold } from "./household";

export interface Other extends Viewer {
  person: Member;
}

// The other people on the page on screen, once for each app they have open on it.
export function useOthers(): Other[] {
  const { client, me, people } = useHousehold();
  const { page, viewers } = useStore(client.presence.store);
  return useMemo(
    () =>
      viewers
        .filter((viewer) => viewer.page === page && viewer.userId !== me.userId)
        .map((viewer) => ({
          ...viewer,
          person: people.find(({ userId }) => userId === viewer.userId) ?? {
            userId: viewer.userId,
            name: "Someone",
            role: "viewer",
          },
        })),
    [page, viewers, me.userId, people],
  );
}

export function peopleIn(others: readonly Other[]): Member[] {
  const people = new Map(others.map(({ person }) => [person.userId, person]));
  return [...people.values()];
}

export const firstName = ({ name }: Member) => name.trim().split(/\s+/)[0] ?? name;
