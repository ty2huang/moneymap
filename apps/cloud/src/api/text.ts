import { Code, ConnectError } from "@connectrpc/connect";

const MAX_LENGTH = 80;

export function readText(text: string, what: string): string {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > MAX_LENGTH) {
    throw new ConnectError(`${what} has to be 1 to ${MAX_LENGTH} characters`, Code.InvalidArgument);
  }
  return trimmed;
}
