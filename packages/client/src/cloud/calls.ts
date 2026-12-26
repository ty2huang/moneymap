import { type Client, Code, ConnectError, createClient, type Transport } from "@connectrpc/connect";
import {
  AccessTokenService,
  DeviceService,
  type GetMeResponse,
  HouseholdService,
  UserService,
} from "@moneymap/contract/cloud";

export const connectCloud = (transport: Transport) => ({
  accessTokens: createClient(AccessTokenService, transport),
  devices: createClient(DeviceService, transport),
  households: createClient(HouseholdService, transport),
  users: createClient(UserService, transport),
});

// Browsers and phones wait for minutes or forever by themselves, such as on a Wi-Fi that lets nothing through.
export const ANSWERS_WITHIN_MS = 20_000;
// For names of people's devices, households and computers. The cloud refuses longer ones.
export const MAX_NAME = 80;

export const PATIENT_RETRIES = 3;
// For what a page can't do without. Someone else may change it, so it's asked for again when the person comes back to the
// page.
export const kept = { retry: true, retryDelay: 3000, staleTime: 60_000 } as const;

export const codeOf = (error: unknown) => ConnectError.from(error).code;

// Null when nobody is signed in.
export async function fetchMe(
  users: Client<typeof UserService>,
  signal: AbortSignal,
): Promise<GetMeResponse | null> {
  try {
    return await users.getMe({}, { signal });
  } catch (error) {
    if (codeOf(error) === Code.Unauthenticated) return null;
    throw error;
  }
}
