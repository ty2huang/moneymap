import { useEffect, useState } from "react";
import { fetchServerStatus } from "./serverStatus";

export function App() {
  const [message, setMessage] = useState("Connecting to your home server…");

  useEffect(() => {
    const abort = new AbortController();
    fetchServerStatus(abort.signal).then(
      (status) => setMessage(`Connected to MoneyMap Server ${status.version}`),
      () => {
        if (!abort.signal.aborted) setMessage("Home server offline");
      },
    );
    return () => abort.abort();
  }, []);

  return (
    <main>
      <h1>MoneyMap</h1>
      <p role="status">{message}</p>
    </main>
  );
}
