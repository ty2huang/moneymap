export function remember<A extends readonly unknown[], T>(make: (...args: A) => T) {
  let last: { args: A; value: T } | null = null;
  return (...args: A): T => {
    if (!last || args.some((arg, i) => !Object.is(arg, last?.args[i]))) {
      last = { args, value: make(...args) };
    }
    return last.value;
  };
}
