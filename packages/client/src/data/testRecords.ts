import type { Account } from "./model";

export const account = (id: string, patch: Partial<Account> = {}): Account => ({
  id,
  name: id,
  type: "chequing",
  currency: "CAD",
  institution: "",
  last4: "",
  ownerId: null,
  startOn: "2026-01-01",
  startBalance: 0,
  creditLimit: null,
  interestRate: null,
  disabledOn: null,
  ...patch,
});

export const byId = <T extends { id: string }>(list: readonly T[]) =>
  new Map(list.map((x) => [x.id, x]));
