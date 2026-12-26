import { create, toBinary } from "@bufbuild/protobuf";
import { type DeviceProof, DeviceProofSchema } from "@moneymap/contract/home";
import { IdentitySchema } from "@moneymap/contract/identity";
import { type CheckedIdentity, type DeviceKey, signConnection } from "./identity";

// The binding is Channel.binding, of the connection that it's for.
export async function proveDevice(
  key: DeviceKey,
  { message }: CheckedIdentity,
  binding: Uint8Array,
): Promise<DeviceProof> {
  return create(DeviceProofSchema, {
    identity: toBinary(IdentitySchema, message),
    deviceKey: key.publicKey,
    signature: await signConnection(key, binding),
  });
}
