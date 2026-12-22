/* UUIDv7: the time first, then randomness, so ids sort in the order they were made. */

let lastTime = 0;
let counter = 0;

export function uuidv7(now = Date.now()): string {
  /* A paste makes many ids in one millisecond, so a counter in the 12 bits after the time keeps them in order. */
  if (now > lastTime) {
    lastTime = now;
    counter = 0;
  } else if (++counter > 0xfff) {
    lastTime++;
    counter = 0;
  }
  const random = crypto.getRandomValues(new Uint8Array(8));
  random[0] = ((random[0] ?? 0) & 0x3f) | 0x80;
  const hex = (n: number, size: number) => n.toString(16).padStart(size, "0");
  const time = hex(lastTime, 12);
  const tail = Array.from(random, (b) => hex(b, 2)).join("");
  return `${time.slice(0, 8)}-${time.slice(8)}-7${hex(counter, 3)}-${tail.slice(0, 4)}-${tail.slice(4)}`;
}
