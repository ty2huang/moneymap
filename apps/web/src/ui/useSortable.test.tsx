import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, test, vi } from "vitest";
import { useSortable } from "./useSortable";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function List({ ids, onDrop }: { ids: string[]; onDrop: () => void }) {
  const { order, bindings } = useSortable({ ids, hasGrips: false, onDrop });
  return (
    <ul {...bindings}>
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

test("Escape suppresses only the click from releasing the dragged item", async () => {
  HTMLElement.prototype.setPointerCapture = () => {};
  const onDrop = vi.fn();
  const page = document.body.appendChild(document.createElement("div"));
  const root = createRoot(page);
  await act(async () => root.render(<List ids={["a", "b"]} onDrop={onDrop} />));
  const item = page.querySelector("[data-item=a]") as HTMLElement;
  const click = vi.fn();
  item.addEventListener("click", click);
  await act(async () => {
    pointer("pointerdown", item, 0);
    pointer("pointermove", item, 50);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  item.click();
  expect(click).toHaveBeenCalledOnce();
  pointer("pointerup", item, 50);
  item.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 }));
  expect(click).toHaveBeenCalledOnce();
  expect(onDrop).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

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
