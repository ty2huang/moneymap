// Rejects with the signal's reason once that's aborted.
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timeout);
      reject(signal?.reason);
    };
    const timeout = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener("abort", stop, { once: true });
  });
}

// For work that's better done before going on, but can take for ever, such as while the cloud can't be reached.
export const forUpTo = (ms: number, work: Promise<unknown>): Promise<unknown> =>
  Promise.race([work, sleep(ms)]);
