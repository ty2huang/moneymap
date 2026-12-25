import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { writePage } from "@moneymap/client/data/codec";
import type { Member, Page } from "@moneymap/client/data/model";
import { Whereabouts } from "@moneymap/client/data/presence";
import { PresenceUpdateSchema } from "@moneymap/contract/home";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { HouseholdContext } from "./household";
import { OthersHere } from "./OthersHere";

afterEach(cleanup);

const people = ["Jordan", "Sam", "Dev", "Kim", "Alex", "Robin"].map(
  (name): Member => ({ userId: name, name: `${name} Lee`, role: "editor" }),
);

function show(viewers: [userId: string, page: Page][]) {
  const [me] = people;
  if (!me) throw new Error("Nobody is looking");
  const presence = new Whereabouts(() => true);
  presence.goTo("accounts");
  for (const [i, [userId, page]] of viewers.entries()) {
    const update = { sessionId: String(i), userId, presence: { page: writePage(page) } };
    presence.receive(create(PresenceUpdateSchema, update));
  }
  const client = { presence } as unknown as HouseholdClient;
  render(
    <HouseholdContext value={{ client, me, people }}>
      <OthersHere />
    </HouseholdContext>,
  );
}

test("names each other person on this page once", () => {
  show([
    ["Sam", "accounts"],
    ["Sam", "accounts"],
    ["Jordan", "accounts"],
    ["Dev", "assets"],
    ["Kim", "accounts"],
  ]);
  const button = screen.getByRole("button", { name: "Sam and Kim are also here" });
  expect(button.textContent).toBe("SLKL");
});

test("counts those that don’t fit", () => {
  show(["Sam", "Dev", "Kim", "Alex", "Robin"].map((name) => [name, "accounts"]));
  expect(screen.getByRole("button").textContent).toBe("SLDLKL+2");
});

test("shows nothing when nobody else is here", () => {
  show([["Jordan", "accounts"]]);
  expect(screen.queryByRole("button")).toBeNull();
});
