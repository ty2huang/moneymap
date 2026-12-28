import { createStore, type StoreApi } from "zustand/vanilla";
import { householdClock, msUntilTomorrow, todayISO } from "./dates";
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
    const stops = [watch(look), householdClock.subscribe(look)];
    return () => {
      clearTimeout(timer);
      for (const stop of stops) stop();
    };
  });
}
