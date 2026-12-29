import { type PointerEvent as ReactPointerEvent, useCallback, useRef, useState } from "react";

export type Place = { before: string } | { after: string };

interface Options {
  ids: string[];
  // With grips, the list is vertical and is dragged by them, with a mouse or by touch. Without, its
  // items flow like words and are dragged by mouse only, so that touch still scrolls the page.
  hasGrips: boolean;
  onDrop: (id: string, to: Place) => void;
}

const FAR_ENOUGH = 5;
const EDGE = 80;

const itemsIn = (list: Element) =>
  [...list.children].filter(
    (x): x is HTMLElement => x instanceof HTMLElement && "item" in x.dataset,
  );

// Lets people drag the children of a list that have a data-item id. Always offer the same moves
// another way, such as in a menu, for keyboards and touch.
export function useSortable({ ids, hasGrips, onDrop }: Options) {
  const [drag, setDrag] = useState<{ id: string; order: string[] } | null>(null);
  const cancel = useRef<(() => void) | null>(null);
  const attach = useCallback(() => () => cancel.current?.(), []);

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    const list = e.currentTarget;
    const target = e.target as Element;
    const item = target.closest<HTMLElement>("[data-item]");
    const id = item?.dataset.item;
    if (e.button !== 0 || !item || !id || item.parentElement !== list) return;
    if (hasGrips ? !target.closest(".grip") : e.pointerType === "touch") return;

    const { pointerId, clientX: startX, clientY: startY } = e;
    cancel.current?.();
    cancel.current = () => finish(false);
    const listening = new AbortController();
    let x = startX;
    let y = startY;
    let order = ids;
    let ghost: HTMLElement | null = null;
    let frame = 0;

    function lift(el: HTMLElement) {
      const { left, top, width, height } = el.getBoundingClientRect();
      ghost = el.cloneNode(true) as HTMLElement;
      for (const x of ghost.querySelectorAll("[id]")) x.removeAttribute("id");
      ghost.classList.add("drag-ghost");
      ghost.inert = true;
      for (const [key, px] of Object.entries({ left, top, width, height })) {
        ghost.style.setProperty(key, `${px}px`);
      }
      document.body.append(ghost);
      document.body.classList.add("is-dragging");
      list.setPointerCapture(pointerId);
      frame = requestAnimationFrame(scrollNearEdge);
    }
    function place(id: string) {
      if (!ghost) return;
      ghost.style.transform = `translate(${hasGrips ? 0 : x - startX}px, ${y - startY}px)`;
      const others = itemsIn(list).filter((el) => el.dataset.item !== id);
      const next = others.findIndex((el) => {
        const { top, bottom, left, width, height } = el.getBoundingClientRect();
        if (hasGrips) return y < top + height / 2;
        return y < top || (y < bottom && x < left + width / 2);
      });
      const otherIds = others.flatMap((el) => el.dataset.item ?? []);
      order = otherIds.toSpliced(next < 0 ? otherIds.length : next, 0, id);
      setDrag({ id, order });
    }
    function scrollNearEdge() {
      // Leaving the page or someone else deleting the item removes it without a pointer event.
      if (!item?.isConnected) {
        finish(false);
        return;
      }
      const over = y < EDGE ? y - EDGE : Math.max(0, y - (window.innerHeight - EDGE));
      if (over && id) {
        window.scrollBy(0, over / 8);
        place(id);
      }
      frame = requestAnimationFrame(scrollNearEdge);
    }
    function finish(isDropped: boolean) {
      cancel.current = null;
      listening.abort();
      if (!ghost || !id) return;
      cancelAnimationFrame(frame);
      ghost.remove();
      if (list.hasPointerCapture?.(pointerId)) list.releasePointerCapture(pointerId);
      document.body.classList.remove("is-dragging");
      setDrag(null);
      if (!isDropped) return;
      // The click that follows a drag mustn't also open the item's menu.
      const swallow = (click: Event) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, { capture: true });
      setTimeout(() => window.removeEventListener("click", swallow, { capture: true }));

      const index = order.indexOf(id);
      if (!item?.isConnected || index === ids.indexOf(id)) return;
      const next = order[index + 1];
      const previous = order[index - 1];
      if (next) onDrop(id, { before: next });
      else if (previous) onDrop(id, { after: previous });
    }

    const { signal } = listening;
    const isThisOne = (event: PointerEvent) => event.pointerId === pointerId;
    document.addEventListener(
      "pointermove",
      (move) => {
        if (!isThisOne(move)) return;
        if (!item.isConnected) {
          finish(false);
          return;
        }
        x = move.clientX;
        y = move.clientY;
        if (!ghost) {
          if (Math.hypot(x - startX, y - startY) < FAR_ENOUGH) return;
          lift(item);
        }
        place(id);
      },
      { signal },
    );
    document.addEventListener("pointerup", (up) => isThisOne(up) && finish(true), { signal });
    document.addEventListener("pointercancel", (e) => isThisOne(e) && finish(false), { signal });
    document.addEventListener(
      "keydown",
      (key) => {
        if (key.key !== "Escape" || !ghost) return;
        key.stopPropagation();
        finish(false);
      },
      { signal, capture: true },
    );
  }

  const place = (id: string) => {
    const index = drag?.order.indexOf(id) ?? -1;
    return index < 0 ? Number.MAX_SAFE_INTEGER : index;
  };
  return {
    // The ids in the order to show them in, which changes while one is dragged.
    order: drag ? ids.toSorted((a, b) => place(a) - place(b)) : ids,
    draggedId: drag?.id,
    bindings: { ref: attach, onPointerDown },
  };
}
