import type { Member } from "./model";

const KEY = "moneymap.person";

export async function fetchPeople(signal?: AbortSignal): Promise<Member[]> {
  const response = await fetch("/api/local/members", { signal: signal ?? null });
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  return (await response.json()) as Member[];
}

export const rememberedPersonId = () => localStorage.getItem(KEY);
export const rememberPerson = (person: Member) => localStorage.setItem(KEY, person.userId);
// The server only accepts these tokens in its local mode. They stand in for
// signing in, which isn't built yet.
export const localToken = (person: Member) => `local:${person.userId}`;
