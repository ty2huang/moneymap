import { create } from "@bufbuild/protobuf";
import { timestampNow } from "@bufbuild/protobuf/wkt";
import { GetHouseholdResponseSchema, Role } from "@moneymap/contract/cloud";
import { expect, test } from "vitest";
import { whyStay, withPeople } from "./members";

interface Person {
  id: string;
  role: Role;
  needsInvite?: boolean;
  hasLeft?: boolean;
}

const household = (...people: Person[]) =>
  withPeople(
    create(GetHouseholdResponseSchema, {
      members: people.map(({ id, role, needsInvite = false, hasLeft = false }) => ({
        user: { id, name: id },
        role,
        needsInvite,
        ...(hasLeft && { leftAt: timestampNow() }),
      })),
    }),
  );

test("says why someone can't leave", () => {
  const me = { id: "me", role: Role.OWNER };
  const why = (...others: Person[]) => whyStay(household(me, ...others), "me");
  expect(why()).toMatch(/only member/);
  expect(why({ id: "gone", role: Role.OWNER, hasLeft: true })).toMatch(/only member/);
  expect(why({ id: "sam", role: Role.EDITOR })).toMatch(/only owner/);
  expect(why({ id: "sam", role: Role.OWNER, needsInvite: true })).toMatch(/can’t get in now/);
  expect(why({ id: "sam", role: Role.OWNER })).toBeNull();
});

test("lets anyone leave who isn't an owner", () => {
  const details = household({ id: "me", role: Role.VIEWER }, { id: "sam", role: Role.OWNER });
  expect(whyStay(details, "me")).toBeNull();
});
