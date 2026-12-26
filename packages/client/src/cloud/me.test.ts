import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { GetMeResponseSchema } from "@moneymap/contract/cloud";
import { expect, test } from "vitest";
import { newsIn } from "./me";

const cottage = { id: "h_1", name: "Cottage" };
type Me = MessageInitShape<typeof GetMeResponseSchema>;
const news = (before: Me, now: Me) =>
  newsIn(create(GetMeResponseSchema, before), create(GetMeResponseSchema, now)).map(
    ({ text }) => text,
  );

test("says once that someone was let in", () => {
  const asking = { waitingFor: [cottage] };
  const isIn = { households: [cottage] };
  const back = { households: [{ ...cottage, needsInvite: true }], ...asking };
  expect(news(asking, isIn)).toEqual(["You’re now in Cottage."]);
  expect(news(back, isIn)).toEqual(["You’re now in Cottage."]);
  expect(news(back, back)).toEqual([]);
  expect(news(asking, {})).toEqual(["You’re no longer asking to join Cottage."]);
});

test("says once that someone who asked to get back in was removed", () => {
  const asking = { households: [{ ...cottage, needsInvite: true }], waitingFor: [cottage] };
  expect(news(asking, {})).toEqual(["You’re no longer in Cottage."]);
});

test("says nothing when a device is linked to an identity that was let in before", () => {
  const unlinked = { households: [{ ...cottage, needsInvite: true }], waitingFor: [cottage] };
  const linked = { households: [cottage], identityId: new Uint8Array(32) };
  expect(news(unlinked, linked)).toEqual([]);
});

test("says nothing about a household on a device that isn't linked once its owner answered", () => {
  const letIn = { households: [{ ...cottage, needsInvite: true }] };
  expect(news({ waitingFor: [cottage] }, letIn)).toEqual([]);
  const linked = { identityId: new Uint8Array(32) };
  expect(news({ waitingFor: [cottage], ...linked }, { ...letIn, ...linked })).toEqual([
    "You’re no longer asking to join Cottage.",
  ]);
});

test("says nothing on a device that works while another one asks to get back in", () => {
  const working = { households: [cottage], waitingFor: [cottage] };
  expect(news(working, working)).toEqual([]);
  expect(news(working, { households: [cottage] })).toEqual([]);
  expect(news(working, { households: [{ ...cottage, needsInvite: true }] })).toEqual([]);
});
