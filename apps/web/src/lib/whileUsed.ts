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
        // React's Strict Mode and page changes unsubscribe and subscribe again at once, which
        // shouldn't restart anything.
        setTimeout(() => {
          if (users) return;
          stop?.();
          stop = null;
        });
      };
    },
  };
}
