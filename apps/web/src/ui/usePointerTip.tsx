import { type ReactNode, useCallback, useState } from "react";
import { createPortal } from "react-dom";

interface Shown<T> {
  // In the window.
  x: number;
  y: number;
  content: T;
}

// Beside the point, or on its other side where there's no room.
function place(el: HTMLElement, { x, y }: Shown<unknown>) {
  const { offsetWidth: width, offsetHeight: height } = el;
  const isTooWide = x + 14 + width > window.innerWidth - 8;
  const top = y - height - 12;
  el.style.left = `${Math.max(8, isTooWide ? x - width - 14 : x + 14)}px`;
  el.style.top = `${top < 8 ? y + 18 : top}px`;
}

// A tooltip that follows the pointer over a chart. What it says has to be somewhere else too, for
// people who don't use a pointer. If what it's about can change while it shows, `show` can take the
// name of that, and `render` turn it into what there is to say about it now.
export function usePointerTip<T extends ReactNode>(
  render: (content: T) => ReactNode = (content) => content,
) {
  const [shown, show] = useState<Shown<T> | null>(null);
  const hide = useCallback(() => show(null), []);
  const attach = (el: HTMLElement | null) => {
    if (!el || !shown) return;
    place(el, shown);
    window.addEventListener("scroll", hide, { capture: true });
    return () => window.removeEventListener("scroll", hide, { capture: true });
  };
  const content = shown && render(shown.content);
  const tip =
    content &&
    createPortal(
      <div className="tooltip is-on" ref={attach} aria-hidden="true">
        {content}
      </div>,
      document.body,
    );
  return { tip, show, hide };
}
