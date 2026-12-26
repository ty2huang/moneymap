import { StorageFailed } from "@moneymap/client/cloud/devices";
import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import type { ReactNode } from "react";
import { Approvals } from "./Approvals";
import { signOut } from "./api";
import { NewDevice } from "./NewDevice";
import { NewerIdentity } from "./NewerIdentity";
import { NoStorage } from "./NoStorage";
import { isLate, Opening } from "./Opening";
import { LinkedContext, useDevices } from "./useDevices";

interface Props {
  user: User;
  me: GetMeResponse;
  children: ReactNode;
}

// Signing in isn't enough to open someone's households. This phone also has to be one of their devices.
export function DeviceGate({ user, me: { households, waitingFor }, children }: Props) {
  const query = useDevices(user.id);
  const { data: device, error, refetch } = query;
  if (!device) {
    if (error instanceof StorageFailed) return <NoStorage onRetry={() => void refetch()} />;
    return <Opening isLate={isLate(query)} onSignOut={signOut} />;
  }
  if (device.is === "unlinked") return <NewDevice user={user} unlinked={device} />;
  return (
    <LinkedContext value={{ user, linked: device, households, waitingFor }}>
      <Approvals>
        {children}
        <NewerIdentity />
      </Approvals>
    </LinkedContext>
  );
}
