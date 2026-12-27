import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Role } from "@moneymap/client/data/model";
import { GetContributionRoomResponseSchema, Plan } from "@moneymap/contract/home";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { UnsetLimits } from "./UnsetLimits";

afterEach(cleanup);

const tfsa = { plan: Plan.TFSA, userId: "u_1" };
const rrsp = { plan: Plan.RRSP, userId: "u_1" };
const entered = { roomEntryId: "r_1", from: "2026-01-01" };

async function renderAlert(
  role: Role,
  people: ((typeof tfsa | typeof rrsp) & Partial<typeof entered>)[],
) {
  const value = create(GetContributionRoomResponseSchema, { people });
  const ask = vi.fn(async () => ({ case: "contributionRoom", value }));
  const client = {
    id: "h_1",
    store: createStore(() => ({ status: "live", role, reportsVersion: 0 })),
    ask,
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role };
  const { container } = render(
    <QueryClientProvider client={newQueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <UnsetLimits />
      </HouseholdContext>
    </QueryClientProvider>,
  );
  return { container, ask };
}

test("counts the limits that aren’t set", async () => {
  await renderAlert("editor", [tfsa, { ...rrsp, ...entered }]);
  expect((await screen.findByText("1")).textContent).toBe("1 not set");
});

test.each([
  ["once all are set", "owner", [{ ...tfsa, ...entered }]],
  ["for viewers, who can’t set them", "viewer", [tfsa]],
] as const)("nothing shows %s", async (_, role, people) => {
  const { container, ask } = await renderAlert(role, [...people]);
  await vi.waitFor(() => expect(ask).toHaveBeenCalled());
  await act(() => ask.mock.results[0]?.value);
  expect(container.textContent).toBe("");
});
