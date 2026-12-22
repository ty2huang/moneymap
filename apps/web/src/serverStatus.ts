import { fromJson } from "@bufbuild/protobuf";
import { type ServerStatus, ServerStatusSchema } from "@moneymap/contract/home";

export async function fetchServerStatus(signal?: AbortSignal): Promise<ServerStatus> {
  const response = await fetch("/healthz", { signal: signal ?? null });
  if (!response.ok) throw new Error(`Server answered ${response.status}`);
  return fromJson(ServerStatusSchema, await response.json());
}
