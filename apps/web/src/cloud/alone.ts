// Runs use in one of this browser's windows at a time, and has the others wait until that one is done or closed.
export async function alone<T>(
  name: string,
  use: () => Promise<T>,
  { onWaiting, signal }: { onWaiting: (isWaiting: boolean) => void; signal: AbortSignal },
): Promise<T> {
  const first = await navigator.locks.request(name, { ifAvailable: true }, async (lock) =>
    lock ? { result: await use() } : null,
  );
  if (first) return first.result;
  onWaiting(true);
  return navigator.locks.request(name, { signal }, () => {
    onWaiting(false);
    return use();
  });
}
