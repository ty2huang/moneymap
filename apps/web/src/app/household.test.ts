import { create } from "@bufbuild/protobuf";
import type { HouseholdClient, Outcome } from "@moneymap/client/data/client";
import type { Edit } from "@moneymap/client/data/model";
import * as pb from "@moneymap/contract/home";
import { expect, test, vi } from "vitest";
import { toast } from "../ui/toast";
import { saveEdits } from "./household";

vi.mock("../ui/toast");

test("a refused group of edits says what was wrong with the one at fault", async () => {
  const edits = ["fine", "changed"].map(
    (id): Edit => ({ op: "delete", kind: "reimbursement", id }),
  );
  const error = create(pb.ErrorSchema, { code: pb.Error_Code.CHANGED_SINCE });
  const outcome: Outcome = {
    saved: false,
    refused: edits.map((edit) => ({ edit, errors: edit.id === "changed" ? [error] : [] })),
  };
  const client = { save: async () => outcome } as Partial<HouseholdClient> as HouseholdClient;
  expect(await saveEdits(client, edits, { allOrNothing: true })).toBe(false);
  expect(toast).toHaveBeenCalledWith(
    "2 changes couldn’t be saved. Someone else has changed it since.",
    "error",
  );
});
