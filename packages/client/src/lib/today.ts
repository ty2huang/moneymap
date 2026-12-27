import { createStore, type StoreApi } from "zustand/vanilla";
import { msUntilTomorrow, todayISO } from "./dates";
import { whileUsed } from "./whileUsed";

// Changes when another day starts. `watch` calls back when the app is in front again, because timers can stand still while
// it isn't.
export function dayStore(watch: (look: () => void) => () => void): StoreApi<{ today: string }> {
  const store = createStore(() => ({ today: todayISO() }));
  return whileUsed(store, () => {
    let timer: ReturnType<typeof setTimeout>;
    const look = () => {
      clearTimeout(timer);
      timer = setTimeout(look, msUntilTomorrow());
      store.setState({ today: todayISO() });
    };
    look();
    const stopWatching = watch(look);
    return () => {
      clearTimeout(timer);
      stopWatching();
    };
  });
}
