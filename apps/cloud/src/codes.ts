// Without letters and digits that look alike.
const ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export function newCode(length: number): string {
  // 32 characters divide 256 evenly, so each is as likely as the others.
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export function readCode(typed: string, length: number): string | null {
  const code = typed.toUpperCase().replace(/[\s-]/g, "");
  return code.length === length && [...code].every((c) => ALPHABET.includes(c)) ? code : null;
}
