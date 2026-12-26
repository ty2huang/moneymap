import { type KeyboardEvent, useState } from "react";

const ARROWS: Record<string, [down: number, right: number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
};

// Makes a grid of buttons one stop in the tab order, with the arrow keys moving between them. Each
// button has its own name in `grid`, by row and column, and null is a place without one.
// Tab goes to `first` until one has been used, or to the first one there is.
export function useGridKeys(grid: readonly (readonly (string | null)[])[], first?: string) {
  const [last, setLast] = useState("");
  const places = grid.flat().filter((place) => place !== null);
  const stop = [last, first].find((place) => place && places.includes(place)) ?? places[0];

  function move(e: KeyboardEvent<HTMLElement>) {
    const arrow = ARROWS[e.key];
    const { place } = (e.target as HTMLElement).dataset;
    if (!arrow || !place) return;
    e.preventDefault();
    let r = grid.findIndex((row) => row.includes(place));
    let c = grid[r]?.indexOf(place) ?? -1;
    for (;;) {
      r += arrow[0];
      c += arrow[1];
      const next = grid[r]?.[c];
      if (next === undefined) return;
      if (next === null) continue;
      const button = `[data-place="${CSS.escape(next)}"]`;
      return e.currentTarget.querySelector<HTMLElement>(button)?.focus();
    }
  }
  const propsOf = (place: string) => ({
    tabIndex: place === stop ? 0 : -1,
    "data-place": place,
    onFocus: () => setLast(place),
  });
  return { propsOf, move };
}
