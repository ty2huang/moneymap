import type { HouseholdClient } from "@moneymap/client/data/client";
import {
  type Edit,
  KINDS,
  type Member,
  type Records,
  type Role,
} from "@moneymap/client/data/model";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { GettingStarted } from "./GettingStarted";
import { forgetFolds } from "./gettingStartedFold";

afterEach(() => {
  cleanup();
  forgetFolds();
});

const some = (n: number, fields: object = {}) =>
  new Map(Array.from({ length: n }, (_, i) => [`${i}`, fields]));
const sam: Member = { userId: "u_2", name: "Sam Lee", role: "editor" };

interface Options {
  role?: Role;
  records?: Partial<Record<keyof Records, Map<string, object>>>;
  others?: Member[];
  // Missing in local mode.
  name?: string | null;
  // The household's.
  id?: string;
}

async function open(options: Options = {}) {
  const { role = "owner", records = {}, others = [], name = "Lee", id = "h_1" } = options;
  const me: Member = { userId: "u_1", name: "Jordan Lee", role };
  const store = createStore(() => ({
    role,
    status: "live",
    records: { ...Object.fromEntries(KINDS.map((kind) => [kind, new Map()])), ...records },
  }));
  const save = vi.fn(async ([edit]: Edit[]) => {
    if (edit?.op !== "update") throw new Error("Not an update");
    act(() =>
      store.setState((s) => ({
        records: { ...s.records, memberSettings: new Map([[edit.id, edit.patch]]) },
      })),
    );
    return { refused: [] };
  });
  const client = { store, save } as unknown as HouseholdClient;
  const router = createRouter({
    routeTree: createRootRoute({ component: GettingStarted }),
    history: createMemoryHistory(),
  });
  await act(async () => {
    render(
      <HouseholdContext value={{ client, me, people: [me, ...others], id, ...(name && { name }) }}>
        <RouterProvider router={router} />
      </HouseholdContext>,
    );
  });
  return { save };
}

const titles = () => screen.queryAllByRole("heading", { level: 3 }).map((h) => h.textContent);
const stepOf = (title: string) =>
  within(screen.getByRole("heading", { name: title }).closest("li") as HTMLElement);
const FOLDS = "moneymap.getting-started.v1";
const fold = () => screen.getByRole("button", { name: "Getting started" });

test("only owners who can invite people are asked to, and viewers see nothing", async () => {
  await open();
  expect(titles()).toHaveLength(6);
  expect(titles()).toContain("Invite your household");
  cleanup();
  await open({ role: "editor" });
  expect(titles()).toHaveLength(5);
  expect(titles()).not.toContain("Invite your household");
  cleanup();
  await open({ name: null });
  expect(titles()).toHaveLength(5);
  cleanup();
  await open({ role: "viewer" });
  expect(screen.queryByText("Getting started")).toBeNull();
});

test("finds out by itself what's done", async () => {
  const builtin = { builtin: true, hidden: false, customPosition: null };
  await open({ records: { category: some(3, builtin), account: some(1), transfer: some(1200) } });
  expect(screen.getByText("2 of 6 done")).toBeDefined();
  expect(stepOf("Add your accounts").getByText("Done · 1 account")).toBeDefined();
  expect(stepOf("Record transfers").getByText("Done · 1,200 transfers")).toBeDefined();
  expect(stepOf("Set up your categories").getByText("Go to Categories").className).toContain(
    "btn-primary",
  );
  cleanup();
  const hidden = new Map([...some(3, builtin), ["x", { ...builtin, hidden: true }]]);
  await open({ records: { category: hidden }, others: [sam] });
  expect(stepOf("Set up your categories").getByText("Done · 1 change so far")).toBeDefined();
  expect(stepOf("Invite your household").getByText("Done · 1 person joined")).toBeDefined();
  cleanup();
  await open({ records: { category: some(2, { ...builtin, customPosition: 1 }) } });
  expect(stepOf("Set up your categories").getByText("Done · in your own order")).toBeDefined();
});

test("steps can be marked as done, and back", async () => {
  const memberSettings = new Map([["u_1", { setupStepsDone: ["investments"] }]]);
  const { save } = await open({ records: { memberSettings } });
  const marked = (setupStepsDone: string[]) => [
    { op: "update", kind: "memberSettings", id: "u_1", patch: { setupStepsDone } },
  ];

  fireEvent.click(stepOf("Record transfers").getByRole("button"));
  expect(save.mock.lastCall?.[0]).toEqual(marked(["investments", "transfers"]));
  expect(screen.getByText("2 of 6 done")).toBeDefined();
  expect(document.activeElement?.textContent).toBe("Open Transfers");

  fireEvent.click(stepOf("Record investments").getByRole("button"));
  expect(save.mock.lastCall?.[0]).toEqual(marked(["transfers"]));
  expect(screen.getByText("1 of 6 done")).toBeDefined();
});

test("keeps what an owner marked while they’re an editor", async () => {
  const memberSettings = new Map([["u_1", { setupStepsDone: ["invite"] }]]);
  const { save } = await open({ role: "editor", records: { memberSettings } });
  fireEvent.click(stepOf("Record transfers").getByRole("button"));
  const [edit] = save.mock.lastCall?.[0] ?? [];
  expect(edit).toMatchObject({ patch: { setupStepsDone: ["invite", "transfers"] } });
});

test("folds once every step is done, but not right when the last one is marked", async () => {
  const records = {
    category: some(1, { builtin: false }),
    ...{ account: some(1), transaction: some(1), transfer: some(1) },
  };
  await open({ role: "editor", records });
  fireEvent.click(stepOf("Record investments").getByRole("button"));
  expect(screen.getByText("All 5 done")).toBeDefined();
  expect(titles()).toHaveLength(5);
  cleanup();

  await open({ role: "editor", records });
  fireEvent.click(stepOf("Record investments").getByRole("button"));
  fireEvent.click(fold());
  fireEvent.click(fold());
  expect(titles()).toHaveLength(5);
  cleanup();
  await open({ role: "editor", records: { ...records, trade: some(1) } });
  expect(titles()).toHaveLength(5);
  fireEvent.click(fold());
  cleanup();

  await open({ role: "editor", records: { ...records, trade: some(1) } });
  expect(fold().getAttribute("aria-expanded")).toBe("false");
  expect(titles()).toHaveLength(0);
  fireEvent.click(fold());
  expect(titles()).toHaveLength(5);
});

test("stays folded for someone who folded it", async () => {
  await open();
  fireEvent.click(fold());
  cleanup();
  await open();
  expect(titles()).toHaveLength(0);
  cleanup();
  await open({ id: "h_2" });
  expect(titles()).toHaveLength(6);
});

test("keeps what another tab saved", async () => {
  await open();
  fireEvent.click(fold());
  const saved = localStorage.getItem(FOLDS) ?? "";
  cleanup();
  forgetFolds();
  await open({ id: "h_2" });
  localStorage.setItem(FOLDS, saved);
  fireEvent.click(fold());
  expect(titles()).toHaveLength(0);
  cleanup();
  await open();
  expect(titles()).toHaveLength(0);
});
