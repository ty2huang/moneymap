import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { Whereabouts } from "./presence";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function connect() {
  const presence = new Whereabouts();
  const sent: { page: pb.Page; recordId: string; field: string }[] = [];
  presence.goTo("transactions");
  presence.connected(({ page, recordId, field }) => sent.push({ page, recordId, field }));
  return { presence, sent };
}
const at = (page: pb.Page, recordId = "", field = "") => ({ page, recordId, field });
const { TRANSACTIONS, TRANSFERS, UNSPECIFIED } = pb.Page;

test("tells the others once connected, and then only the last of many moves", () => {
  const { presence, sent } = connect();
  expect(sent).toEqual([at(TRANSACTIONS)]);
  for (const id of ["a", "b", "c"]) {
    presence.select("transactions", { recordId: id, column: "amount" });
  }
  expect(sent).toHaveLength(1);
  vi.runAllTimers();
  expect(sent).toEqual([at(TRANSACTIONS), at(TRANSACTIONS, "c", "amount")]);
});

test("doesn’t repeat itself, except on a new connection", () => {
  const { presence, sent } = connect();
  vi.runAllTimers();
  presence.select("transactions", null);
  vi.runAllTimers();
  expect(sent).toHaveLength(1);
  presence.disconnected();
  presence.connected(({ page, recordId, field }) => sent.push({ page, recordId, field }));
  expect(sent).toEqual([at(TRANSACTIONS), at(TRANSACTIONS)]);
});

test("a page that was left can’t say what’s selected any more", () => {
  const { presence, sent } = connect();
  presence.select("transactions", { recordId: "a", column: "" });
  presence.goTo("transfers");
  presence.select("transactions", { recordId: "b", column: "" });
  vi.runAllTimers();
  expect(sent.at(-1)).toEqual(at(TRANSFERS));
});

test("nobody is anywhere while the app is in the background", () => {
  const { presence, sent } = connect();
  vi.runAllTimers();
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
  presence.update();
  vi.runAllTimers();
  expect(sent.at(-1)).toEqual(at(UNSPECIFIED));
  visibility.mockReturnValue("visible");
  presence.update();
  expect(sent.at(-1)).toEqual(at(TRANSACTIONS));
});

test("follows the others until they leave or the connection is lost", () => {
  const { presence } = connect();
  const hear = (sessionId: string, place?: { page: pb.Page; recordId?: string }) =>
    presence.receive(
      create(pb.PresenceUpdateSchema, {
        sessionId,
        userId: "sam",
        ...(place && { presence: place }),
      }),
    );
  const pages = () => presence.store.getState().viewers.map(({ page }) => page);
  hear("one", { page: TRANSACTIONS });
  hear("two", { page: TRANSFERS });
  hear("one", { page: TRANSFERS, recordId: "x" });
  expect(pages()).toEqual(["transfers", "transfers"]);
  hear("two");
  expect(presence.store.getState().viewers).toEqual([
    { sessionId: "one", userId: "sam", page: "transfers", recordId: "x", column: "" },
  ]);
  hear("one", { page: UNSPECIFIED });
  expect(pages()).toEqual([]);
  hear("one", { page: TRANSACTIONS });
  presence.disconnected();
  expect(pages()).toEqual([]);
});
