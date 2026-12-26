import { useSyncExternalStore } from "react";

const OPEN = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";
const TYPED_IN = "input, select, textarea, [role=grid], [role=grid] *";
// Focus goes through the page itself while a dialog closes or someone clicks from one field to the next.
const SETTLES_MS = 300;

const isInUse = () => !!document.querySelector(OPEN) || !!document.activeElement?.matches(TYPED_IN);

function subscribe(onChange: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(onChange, SETTLES_MS);
  };
  document.addEventListener("focusin", settle);
  document.addEventListener("focusout", settle);
  return () => {
    clearTimeout(timer);
    document.removeEventListener("focusin", settle);
    document.removeEventListener("focusout", settle);
  };
}

// Whether a dialog that opens by itself would get in the way of what the person is doing, such as take what they type.
export const useIsPageInUse = () => useSyncExternalStore(subscribe, isInUse);
