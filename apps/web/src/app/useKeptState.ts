import type { HouseholdClient } from "@moneymap/client/data/client";
import { useState } from "react";
import { useHousehold } from "./household";

const kept = new WeakMap<HouseholdClient, Map<string, unknown>>();

// State that's still there after going to another page and back, until the household closes.
export function useKeptState<T>(name: string, initial: T): [T, (value: T) => void] {
  const { client } = useHousehold();
  const [value, setValue] = useState(() => {
    const values = kept.get(client);
    return values?.has(name) ? (values.get(name) as T) : initial;
  });
  return [
    value,
    (next) => {
      const values = kept.get(client) ?? new Map<string, unknown>();
      kept.set(client, values.set(name, next));
      setValue(() => next);
    },
  ];
}
