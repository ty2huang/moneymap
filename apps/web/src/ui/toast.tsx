import type { ReactNode } from "react";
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
  isLeaving: boolean;
}

const LEAVE_MS = 250;
const HELD_MS = 1500;
const SHOWN_MS: Record<Tone, number> = { success: 3200, info: 5000, error: 5000 };
const WITH_ACTION_MS = 8000;

const store = createStore<{ toasts: Toast[]; said: string }>(() => ({ toasts: [], said: "" }));
let lastId = 0;
let heldId: number | null = null;

const remove = (id: number) =>
  store.setState(({ toasts }) => ({ toasts: toasts.filter((t) => t.id !== id) }));

function leaveAfter(id: number, ms: number) {
  setTimeout(() => {
    if (heldId === id) {
      leaveAfter(id, HELD_MS);
      return;
    }
    store.setState(({ toasts }) => ({
      toasts: toasts.map((t) => (t.id === id ? { ...t, isLeaving: true } : t)),
    }));
    setTimeout(() => remove(id), LEAVE_MS);
  }, ms);
}

export function toast(message: ReactNode, tone: Tone = "success", action?: Action) {
  const id = ++lastId;
  store.setState(({ toasts }) => ({
    toasts: [
      ...toasts.filter((t) => !(action && t.action) && t.message !== message),
      { id, tone, message, action, isLeaving: false },
    ],
  }));
  leaveAfter(id, action ? WITH_ACTION_MS : SHOWN_MS[tone]);
}

export const announce = (said: string) => store.setState({ said });

const ICONS = { success: "check", info: "info", error: "alert" } as const;

function ToastItem({ id, tone, message, action, isLeaving }: Toast) {
  const hold = () => {
    heldId = id;
  };
  const release = () => {
    if (heldId === id) heldId = null;
  };
  return (
    <div className={`toast toast-${tone} ${isLeaving ? "is-leaving" : ""}`}>
      <Icon name={ICONS[tone]} />
      <span>{message}</span>
      {action && (
        <button
          type="button"
          className="toast-action"
          onPointerEnter={hold}
          onPointerLeave={release}
          onFocus={hold}
          onBlur={release}
          onClick={() => {
            release();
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
