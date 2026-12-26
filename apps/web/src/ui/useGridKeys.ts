import { type KeyboardEvent, useState } from "react";

type Line = readonly (string | null)[];

const ARROWS: Record<string, { isAcross: boolean; step: number }> = {
  ArrowUp: { isAcross: false, step: -1 },
  ArrowDown: { isAcross: false, step: 1 },
  ArrowLeft: { isAcross: true, step: -1 },
  ArrowRight: { isAcross: true, step: 1 },
};

// Makes a grid of buttons one stop in the tab order, with the arrow keys moving between them. Each
// button has its own name in `grid`, by row and column, and null is a place without one.
// Tab goes to `first` until one has been used, or to the first one there is. If a column isn't drawn
// in the order of the rows, `columns` has what's in each from top to bottom.
export function useGridKeys(
  grid: readonly Line[],
  { first, columns }: { first?: string | undefined; columns?: readonly Line[] } = {},
) {
  const [last, setLast] = useState("");
  const places = grid.flat().filter((place) => place !== null);
  const stop = [last, first].find((place) => place && places.includes(place)) ?? places[0];

  function move(e: KeyboardEvent<HTMLElement>) {
    const arrow = ARROWS[e.key];
    const { place } = (e.target as HTMLElement).dataset;
    if (!arrow || !place) return;
    e.preventDefault();
    const next = nextTo(place, arrow);
    if (!next) return;
    const button = `[data-place="${CSS.escape(next)}"]`;
    e.currentTarget.querySelector<HTMLElement>(button)?.focus();
  }
  function nextTo(place: string, { isAcross, step }: { isAcross: boolean; step: number }) {
    const row = grid.find((line) => line.includes(place)) ?? [];
    const column =
      columns?.find((line) => line.includes(place)) ??
      grid.map((line) => line[row.indexOf(place)] ?? null);
    const line = (isAcross ? row : column).filter((x) => x !== null);
    return line[line.indexOf(place) + step];
  }
  const propsOf = (place: string) => ({
    tabIndex: place === stop ? 0 : -1,
    "data-place": place,
    onFocus: () => setLast(place),
  });
  return { propsOf, move };
}
