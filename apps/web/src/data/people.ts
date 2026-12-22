/*
 * Who's using the app, for as long as there's no sign-in. The server only accepts these tokens in its local mode, and lists
 * the people it has. The choice is remembered in this browser.
 */
import type { Member } from "./model";

const KEY = "moneymap.person";

export async function fetchPeople(signal?: AbortSignal): Promise<Member[]> {
  const response = await fetch("/api/local/members", { signal: signal ?? null });
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  return (await response.json()) as Member[];
}

export function rememberedPerson(people: Member[]): Member | undefined {
  const id = localStorage.getItem(KEY);
  return people.find((p) => p.userId === id);
}
export const rememberPerson = (person: Member) => localStorage.setItem(KEY, person.userId);
export const localToken = (person: Member) => `local:${person.userId}`;
