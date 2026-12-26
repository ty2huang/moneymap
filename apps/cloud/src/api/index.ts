import { createConnectRouter, createContextValues } from "@connectrpc/connect";
import {
  universalServerRequestFromFetch,
  universalServerResponseToFetch,
} from "@connectrpc/connect/protocol";
import {
  AccessTokenService,
  DeviceService,
  HouseholdService,
  UserService,
} from "@moneymap/contract/cloud";
import type { Auth } from "../auth";
import type { Database } from "../db";
import { accessTokenService } from "./access";
import { authKey, databaseKey, envKey, logFailures, signedInOnly } from "./context";
import { deviceService } from "./devices";
import { householdService } from "./households";
import { userService } from "./users";

const PREFIX = "/api";

const router = createConnectRouter({
  grpc: false,
  grpcWeb: false,
  interceptors: [logFailures, signedInOnly],
  readMaxBytes: 64 * 1024,
})
  .service(UserService, userService)
  .service(DeviceService, deviceService)
  .service(HouseholdService, householdService)
  .service(AccessTokenService, accessTokenService);
const handlers = new Map(router.handlers.map((h) => [`${PREFIX}${h.requestPath}`, h]));

export async function handleApi(request: Request, env: Env, db: Database, auth: Auth) {
  const handler = handlers.get(new URL(request.url).pathname);
  if (!handler) return new Response("Not found", { status: 404 });
  const contextValues = createContextValues()
    .set(envKey, () => env)
    .set(databaseKey, () => db)
    .set(authKey, () => auth);
  const answer = await handler({ ...universalServerRequestFromFetch(request, {}), contextValues });
  return universalServerResponseToFetch(answer);
}
