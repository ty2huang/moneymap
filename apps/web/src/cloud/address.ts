// The same page at the app's own address, if it was opened at another one that also leads to the app. People can't sign in
// there.
export function pageAtOwnAddress(
  opened: string,
  own: string | undefined = import.meta.env.VITE_ADDRESS,
): string | undefined {
  const { origin } = new URL(opened);
  return own && origin !== own ? own + opened.slice(origin.length) : undefined;
}
