import { fromBinary } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { type SignedStatement, type Statement, StatementSchema } from "@moneymap/contract/identity";

const MAX_STATEMENT_BYTES = 256;

const utf8 = (text: string) => new TextEncoder().encode(text);
const invalid = (what: string) => new ConnectError(what, Code.InvalidArgument);

function join(first: Uint8Array, second: Uint8Array) {
  const joined = new Uint8Array(first.length + second.length);
  joined.set(first);
  joined.set(second, first.length);
  return joined;
}

export const sha256 = async (data: Uint8Array) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(data)));

export const isSame = (a: Uint8Array, b: Uint8Array) => a.toHex() === b.toHex();

async function importDevice(publicKey: Uint8Array): Promise<CryptoKey> {
  const algorithm = { name: "ECDSA", namedCurve: "P-256" };
  // Browsers and phones also have a shorter form, and one key would then count as two devices.
  if (publicKey.length !== 65) throw invalid("not a device's public key");
  try {
    return await crypto.subtle.importKey("raw", new Uint8Array(publicKey), algorithm, false, [
      "verify",
    ]);
  } catch {
    throw invalid("not a device's public key");
  }
}

export async function checkDeviceKey(publicKey: Uint8Array) {
  await importDevice(publicKey);
}

async function checkDevice(publicKey: Uint8Array, signed: Uint8Array, signature: Uint8Array) {
  const key = await importDevice(publicKey);
  const how = { name: "ECDSA", hash: "SHA-256" };
  const isRight = await crypto.subtle.verify(
    how,
    key,
    new Uint8Array(signature),
    new Uint8Array(signed),
  );
  if (!isRight) throw invalid("the signature isn't the device's");
}

export const checkSession = (publicKey: Uint8Array, sessionId: string, signature: Uint8Array) =>
  checkDevice(publicKey, utf8(`moneymap-session\n${sessionId}`), signature);

// Whether its device may sign it is for the caller to check.
export async function readStatement(signed: SignedStatement | undefined): Promise<Statement> {
  if (!signed) throw invalid("a statement is missing");
  if (signed.statement.length > MAX_STATEMENT_BYTES) throw invalid("not a statement");
  let statement: Statement;
  try {
    statement = fromBinary(StatementSchema, signed.statement);
  } catch {
    throw invalid("not a statement");
  }
  const text = join(utf8("moneymap-identity\n"), signed.statement);
  await checkDevice(statement.signedBy, text, signed.signature);
  return statement;
}

export async function checkJoining(
  inviteKey: Uint8Array,
  newestStatement: Uint8Array,
  signature: Uint8Array,
) {
  const signed = join(utf8("moneymap-join\n"), await sha256(newestStatement));
  const key = await crypto.subtle.importKey("raw", new Uint8Array(inviteKey), "Ed25519", false, [
    "verify",
  ]);
  if (!(await crypto.subtle.verify("Ed25519", key, new Uint8Array(signature), signed))) {
    throw invalid("the invite's signature is for another identity");
  }
}
