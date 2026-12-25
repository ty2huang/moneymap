import { expect, test } from "vitest";
import { joinStep, type Step, stepOf, Touched, takeBack } from "./history";
import { type ChangeSet, noRecords, type Trade } from "./model";
import { byId } from "./testRecords";

const trade: Trade = {
  id: "t",
  date: "2026-12-01",
  side: "buy",
  accountId: "us",
  symbol: "K",
  exchange: "",
  shares: null,
  price: null,
  fee: 0,
  description: "",
};
const recordsWith = (patch: Partial<Trade>) => ({
  ...noRecords(),
  trade: byId([{ ...trade, ...patch }]),
});
const stepFrom = (before: Partial<Trade>, after: Partial<Trade>): Step => {
  const record = { ...trade, ...after };
  const set = { changes: [{ kind: "trade", id: "t", op: "update", record }] };
  return stepOf(set as unknown as ChangeSet, recordsWith(before));
};

test("a symbol and its exchange are only put back together", () => {
  const step = stepFrom({ symbol: "K" }, { symbol: "XEQT" });
  const back = takeBack(step, recordsWith({ symbol: "XEQT" }), new Touched());
  expect(back.edits).toMatchObject([{ patch: { symbol: "K", exchange: "" } }]);

  const changed = recordsWith({ symbol: "XEQT", exchange: "TSX" });
  expect(takeBack(step, changed, new Touched())).toMatchObject({
    edits: [],
    left: [{ what: "cell" }],
  });
});

test("redoing a symbol takes off the exchange that the one before it got meanwhile", () => {
  const undone = stepFrom({ symbol: "XEQT" }, { symbol: "K" });
  const found = stepFrom({ symbol: "K" }, { symbol: "K", exchange: "NYSE" });
  const [redo] = joinStep([undone], found, "symbol");
  const now = recordsWith({ symbol: "K", exchange: "NYSE" });
  expect(takeBack(redo ?? [], now, new Touched()).edits).toMatchObject([
    { patch: { symbol: "XEQT", exchange: "" } },
  ]);
});

test("what follows someone else’s change isn’t part of the step", () => {
  const found = stepFrom({ symbol: "T" }, { symbol: "T", exchange: "NYSE" });
  const now = recordsWith({ symbol: "T", exchange: "NYSE" });
  const creation = { changes: [{ kind: "trade", id: "t", op: "create", record: trade }] };
  const added = stepOf(creation as unknown as ChangeSet, noRecords());
  const edited = stepFrom({ symbol: "XEQT" }, { symbol: "K" });
  for (const step of [added, edited]) {
    const [joined] = joinStep([step], found, "symbol");
    const back = takeBack(joined ?? [], now, new Touched());
    expect(back.edits).toEqual([]);
    expect(back.left).not.toEqual([]);
  }
});
