import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";

type Answer = (request: Record<string, unknown>) => unknown;

export const refusal = (status: number, code: string) => Response.json({ code }, { status });

const untilAborted = (signal: AbortSignal | null | undefined) =>
  new Promise<never>((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason));
  });

// Answers the calls to the cloud's API, by the name of the method.
export function stubCloud(answers: Record<string, Answer>) {
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(input), "http://test").pathname;
    const answer = answers[path.split("/").slice(-1)[0] ?? ""];
    if (!answer) throw new Error(`No answer for ${path}`);
    const { body } = init ?? {};
    const text = ArrayBuffer.isView(body) ? new TextDecoder().decode(body) : String(body ?? "{}");
    const answered = await Promise.race([answer(JSON.parse(text)), untilAborted(init?.signal)]);
    return answered instanceof Response ? answered : Response.json(answered);
  });
  vi.stubGlobal("fetch", fetch);
  return fetch;
}

export const renderWithQueries = (page: ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}>{page}</QueryClientProvider>);
