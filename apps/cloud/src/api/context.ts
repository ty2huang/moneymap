import { Code, ConnectError, createContextKey, type Interceptor } from "@connectrpc/connect";
import { AccessTokenService, HouseholdService } from "@moneymap/contract/cloud";
import type { Auth } from "../auth";
import type { Database } from "../db";
import { deviceOf, hasIdentity, type LinkedDevice } from "./linkedDevice";

export interface Caller {
  id: string;
  name: string;
  email: string;
  sessionId: string;
  // Undefined until LinkSession.
  device: LinkedDevice | undefined;
}

const unset = (name: string) => () => {
  throw new Error(`${name} is missing from the request's context`);
};
export const envKey = createContextKey<() => Env>(unset("env"));
export const databaseKey = createContextKey<() => Database>(unset("database"));
export const authKey = createContextKey<() => Auth>(unset("auth"));
export const callerKey = createContextKey<() => Caller>(unset("caller"));

export const signedInOnly: Interceptor = (next) => async (request) => {
  const auth = request.contextValues.get(authKey)();
  const session = await auth.api.getSession({ headers: request.header });
  if (!session) throw new ConnectError("sign in first", Code.Unauthenticated);
  const { id, name, email } = session.user;
  const sessionId = session.session.id;
  const db = request.contextValues.get(databaseKey)();
  const device = await deviceOf(db, sessionId);
  // People without an identity may still have the web app open that didn't know about devices.
  if (!device && FOR_DEVICES.has(request.service.typeName) && (await hasIdentity(db, id))) {
    throw new ConnectError("approve this device first", Code.PermissionDenied);
  }
  request.contextValues.set(callerKey, () => ({ id, name, email, sessionId, device }));
  return next(request);
};

const FOR_DEVICES = new Set([HouseholdService.typeName, AccessTokenService.typeName]);

export const logFailures: Interceptor = (next) => async (request) => {
  try {
    return await next(request);
  } catch (error) {
    if (!(error instanceof ConnectError)) {
      const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
      console.error({ message: "request failed", method: request.method.name, error: detail });
    }
    throw error;
  }
};
