import { randomBytes } from "node:crypto";
import { exportJWK, generateKeyPair } from "jose";

// Prints a new .env for apps/cloud. Only Google's client is missing, which the README explains.
const { privateKey } = await generateKeyPair("EdDSA", { extractable: true });
const { kty, crv, d, x } = await exportJWK(privateKey);
console.log(`APP_ORIGIN='http://localhost:5173'
AUTH_SECRET='${randomBytes(32).toString("base64url")}'
GOOGLE_CLIENT_ID=''
GOOGLE_CLIENT_SECRET=''
ACCESS_TOKEN_KEYS='${JSON.stringify([{ kty, crv, d, x }])}'
TUNNELS='off'`);
