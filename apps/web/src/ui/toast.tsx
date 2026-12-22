/* Short messages at the bottom of the window, and messages only for screen readers. */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { createStore, useStore } from "zustand";
import { Icon } from "./Icon";

type Tone = "success" | "info" | "error";
interface Action {
  label: string;
  onClick: () => void;
}
interface Toast {
  id: number;
  tone: Tone;
  message: ReactNode;
  action?: Action | undefined;
}

const store = createStore<{ toasts: Toast[]; said: string }>(() => ({ toasts: [], said: "" }));
let lastId = 0;

/** action: adds a button, which gets more time and replaces the last one like it. */
export function toast(message: ReactNode, tone: Tone = "success", action?: Action) {
  const id = ++lastId;
  store.setState(({ toasts }) => ({
    toasts: [
      ...toasts.filter((t) => !(action && t.action) && t.message !== message),
      { id, tone, message, action },
    ],
  }));
}
const remove = (id: number) =>
  store.setState(({ toasts }) => ({ toasts: toasts.filter((t) => t.id !== id) }));

/** Tells screen readers about a change that's only visible on screen. */
export const announce = (said: string) => store.setState({ said });

const ICONS = { success: "check", info: "info", error: "alert" } as const;

function ToastItem({ id, tone, message, action }: Toast) {
  const [isIn, setIsIn] = useState(false);
  const element = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setIsIn(true));
    let timer: ReturnType<typeof setTimeout>;
    const closeLater = (ms: number) => {
      timer = setTimeout(() => {
        if (action && element.current?.matches(":hover, :focus-within")) {
          closeLater(1500);
          return;
        }
        setIsIn(false);
        timer = setTimeout(() => remove(id), 250);
      }, ms);
    };
    closeLater(action ? 8000 : 3200 + (tone === "success" ? 0 : 1800));
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [id, tone, action]);

  return (
    <div ref={element} className={`toast toast-${tone} ${isIn ? "is-in" : ""}`}>
      <Icon name={ICONS[tone]} />
      <span>{message}</span>
      {action && (
        <button
          type="button"
          className="toast-action"
          onClick={() => {
            remove(id);
            action.onClick();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export function Toasts() {
  const { toasts, said } = useStore(store);
  return (
    <>
      <div id="toast-root" aria-live="polite">
        {toasts.map((t) => (
          <ToastItem key={t.id} {...t} />
        ))}
      </div>
      <div className="sr-only" aria-live="polite">
        {said}
      </div>
    </>
  );
}
