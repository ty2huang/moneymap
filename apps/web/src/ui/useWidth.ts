import { useCallback, useState } from "react";

// The width of an element, for something drawn to fit it. Zero until it's on the page.
export function useWidth(): [
  ref: (el: HTMLElement | null) => (() => void) | undefined,
  width: number,
] {
  const [width, setWidth] = useState(0);
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el) return;
    setWidth(el.clientWidth);
    const resized = new ResizeObserver(() => setWidth(el.clientWidth));
    resized.observe(el);
    return () => resized.disconnect();
  }, []);
  return [ref, width];
}
