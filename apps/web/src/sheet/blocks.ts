import { formatCells, parseCells } from "./clipboard";
import { rangeOf, type Selected } from "./selection";
import type { Change, Column, SheetRow } from "./types";

export interface Block<R> {
  kind: "paste" | "fill" | "clear";
  targets: (R | null)[];
  // Undefined where a pasted line is shorter than the others.
  texts: (string | undefined)[][];
  c1: number;
}

export function blockText<R extends SheetRow, P>(
  selected: Selected,
  rows: readonly R[],
  columns: Column<R, P>[],
): string {
  const { r1, r2, c1, c2 } = rangeOf(selected);
  const covered = columns.slice(c1, c2 + 1);
  const copied = rows.slice(r1, r2 + 1).filter((row) => !row.isNew || r1 === r2);
  return formatCells(copied.map((row) => covered.map((col) => col.text(row))));
}

export function pastedBlock<R extends SheetRow>(
  text: string,
  selected: Selected,
  rows: readonly R[],
): Block<R> {
  const cells = parseCells(text);
  const { r1, r2, c1, c2 } = rangeOf(selected);
  const width = Math.max(...cells.map((line) => line.length));
  const tile = (size: number, chosen: number) => (chosen % size === 0 ? chosen : size);
  const h = rows[r1]?.isNew ? cells.length : tile(cells.length, r2 - r1 + 1);
  const w = tile(width, c2 - c1 + 1);
  const targets = Array.from({ length: h }, (_, i) => {
    const row = rows[r1 + i];
    return row && !row.isNew ? row : null;
  });
  const texts = targets.map((_, i) =>
    Array.from({ length: w }, (__, j) => cells[i % cells.length]?.[j % width]),
  );
  return { kind: "paste", targets, texts, c1 };
}

export function filledBlock<R extends SheetRow, P>(
  { r1, r2, c1, c2 }: ReturnType<typeof rangeOf>,
  to: number,
  rows: readonly R[],
  columns: Column<R, P>[],
): Block<R> {
  const covered = columns.slice(c1, c2 + 1);
  const targets: R[] = [];
  const texts: string[][] = [];
  for (let r = r2 + 1; r <= to; r++) {
    const target = rows[r];
    const source = rows[r1 + ((r - r2 - 1) % (r2 - r1 + 1))];
    if (!target || target.isNew || !source) continue;
    targets.push(target);
    texts.push(covered.map((col) => (col.editText ?? col.text)(source)));
  }
  return { kind: "fill", targets, texts, c1 };
}

export function clearedBlock<R extends SheetRow>(
  { c1, c2 }: ReturnType<typeof rangeOf>,
  targets: R[],
): Block<R> {
  const empty = Array<string>(c2 - c1 + 1).fill("");
  return { kind: "clear", targets, texts: targets.map(() => empty), c1 };
}

export interface SkippedRow {
  // One-based within the paste or fill.
  row: number;
  reason: string;
}

export function readBlock<R extends SheetRow, P extends object>(
  { kind, targets, texts, c1 }: Block<R>,
  columns: Column<R, P>[],
  blank: R,
): { changes: Change<R, P>[]; problems: string[]; skippedRows: SkippedRow[] } {
  const width = texts[0]?.length ?? 0;
  const signed = Array.from({ length: width }, (_, j) =>
    texts.some((line) => /^\s*[-+−(]/.test(line[j] ?? "")),
  );
  const covered = columns.slice(c1, c1 + width);
  const coveredKeys = covered.map((col) => col.key);
  const problems: string[] = [];
  const skippedRows: SkippedRow[] = [];
  const changes: Change<R, P>[] = [];
  targets.forEach((target, i) => {
    const row = target ?? blank;
    const textAt = (j: number) => (texts[i]?.[j] ?? "").trim();
    const given = covered.filter((_, j) => textAt(j)).map((col) => col.key);
    if (!target && !given.length) return;
    let draft: R = row;
    let patch = {} as P;
    const cellProblems: string[] = [];
    for (const [j, column] of covered.entries()) {
      const text = textAt(j);
      const isMissing = texts[i]?.[j] === undefined;
      if (target && isMissing) continue;
      // An empty account cell in a new row doesn't mean the default account. Neither does a missing
      // one where an account is required.
      const isGiven = column.isAccount && (column.required || !isMissing);
      if (!text && !target && !isGiven) continue;
      const context = { signed: signed[j] ?? false, covered: coveredKeys, given };
      let change: P | null = null;
      let problem: string | undefined;
      if (text) {
        const result = column.parse(text, draft, context);
        if ("patch" in result) change = result.patch;
        else problem = result.error;
      } else {
        change = column.clear(draft, context);
        problem = column.required;
      }
      if (change) {
        draft = { ...draft, ...change };
        patch = { ...patch, ...change };
      } else if (problem) {
        if (column.isAccount && kind !== "clear") {
          skippedRows.push({ row: i + 1, reason: problem });
          return;
        }
        cellProblems.push(problem);
      }
    }
    problems.push(...cellProblems);
    if (Object.keys(patch).length) changes.push({ row, patch });
  });
  return { changes, problems, skippedRows };
}
