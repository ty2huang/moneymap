import type { StoreApi } from "zustand/vanilla";

export function whileUsed<T>(store: StoreApi<T>, start: () => () => void): StoreApi<T> {
  let users = 0;
  let stop: (() => void) | null = null;
  return {
    ...store,
    subscribe(listener) {
      const unsubscribe = store.subscribe(listener);
      users++;
      stop ??= start();
      return () => {
        unsubscribe();
        users--;
        setTimeout(() => {
          if (users) return;
          stop?.();
          stop = null;
        });
      };
    },
  };
}
