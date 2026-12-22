import { useQuery } from "@tanstack/react-query";
import { fetchServerStatus } from "./serverStatus";

export function App() {
  const status = useQuery({
    queryKey: ["serverStatus"],
    queryFn: ({ signal }) => fetchServerStatus(signal),
  });

  return (
    <main>
      <h1>MoneyMap</h1>
      <p role="status">
        {status.isSuccess && `Connected to MoneyMap Server ${status.data.version}`}
        {status.isPending && "Connecting to your home server…"}
        {status.isError && "Home server offline"}
      </p>
    </main>
  );
}
