import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { useSortable } from "./useSortable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function List({ ids, onDrop }: { ids: string[]; onDrop: () => void }) {
  const { order, onPointerDown } = useSortable({ ids, hasGrips: false, onDrop });
  return (
    <ul onPointerDown={onPointerDown}>
      {order.map((id) => (
        <li key={id} data-item={id} />
      ))}
    </ul>
  );
}

function pointer(type: string, target: EventTarget, x: number) {
  const event = new MouseEvent(type, { bubbles: true, clientX: x });
  target.dispatchEvent(Object.assign(event, { pointerId: 1, pointerType: "mouse" }));
}

test.each([
  ["its page closes", null],
  ["someone else deletes the item", ["b"]],
])("a drag ends without a move when %s", async (_, idsAfter) => {
  HTMLElement.prototype.setPointerCapture = () => {};
  const onDrop = vi.fn();
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  await act(async () => root.render(<List ids={["a", "b"]} onDrop={onDrop} />));
  const item = page.querySelector("[data-item=a]") as Element;
  await act(async () => {
    pointer("pointerdown", item, 0);
    pointer("pointermove", item, 50);
  });
  expect(document.querySelector(".drag-ghost")).not.toBeNull();

  await act(async () => root.render(idsAfter && <List ids={idsAfter} onDrop={onDrop} />));
  await vi.waitFor(() => expect(document.querySelector(".drag-ghost")).toBeNull());
  expect(document.body.className).not.toContain("is-dragging");
  await act(async () => pointer("pointerup", document, 50));
  expect(onDrop).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});
