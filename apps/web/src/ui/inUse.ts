import { useSyncExternalStore } from "react";

const OPEN = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";
const SHEET = "[role=grid]";
const TYPED_IN = `input, select, textarea, ${SHEET}, ${SHEET} *`;
// Focus goes through the page itself while a dialog closes or someone clicks from one field to the next.
const SETTLES_MS = 300;

// A sheet takes the focus when its page opens, before the person does anything in it.
const usedSheets = new WeakSet<Element>();

function isInUse() {
  if (document.querySelector(OPEN)) return true;
  const focused = document.activeElement;
  if (!focused?.matches(TYPED_IN)) return false;
  return !focused.matches(SHEET) || usedSheets.has(focused);
}

function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, SETTLES_MS);
  };
  const onUse = ({ target }: Event) => {
    const sheet = target instanceof Element && target.closest(SHEET);
    if (!sheet || usedSheets.has(sheet)) return;
    usedSheets.add(sheet);
    settle();
  };
  document.addEventListener("keydown", onUse, true);
  document.addEventListener("pointerdown", onUse, true);
  document.addEventListener("focusin", settle);
  document.addEventListener("focusout", settle);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("keydown", onUse, true);
    document.removeEventListener("pointerdown", onUse, true);
    document.removeEventListener("focusin", settle);
    document.removeEventListener("focusout", settle);
  };
}

// Whether a dialog that opens by itself would get in the way of what the person is doing, such as take what they type.
export const useIsPageInUse = () => useSyncExternalStore(subscribe, isInUse);
