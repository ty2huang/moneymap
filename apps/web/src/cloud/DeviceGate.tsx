import { PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import { StorageFailed } from "@moneymap/client/cloud/devices";
import { isMeOutdated } from "@moneymap/client/cloud/me";
import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import { Approvals } from "./Approvals";
import { NewDevice } from "./NewDevice";
import { NewerIdentity } from "./NewerIdentity";
import { NoStorage } from "./NoStorage";
import { Opening } from "./Opening";
import { SignedIn } from "./SignedIn";
import { LinkedContext, useDevices } from "./useDevices";

// Signing in isn't enough to open someone's households. This device also has to be one of theirs.
export function DeviceGate({ user, me }: { user: User; me: GetMeResponse }) {
  const { data: device, error, failureCount, refetch } = useDevices(user.id);
  // What this page kept about the device can be from before someone signed in again on another page.
  if (!device || isMeOutdated(me, device)) {
    if (error instanceof StorageFailed) {
      return <NoStorage user={user} onRetry={() => void refetch()} />;
    }
    return <Opening isLate={failureCount >= PATIENT_RETRIES} />;
  }
  if (device.is === "unlinked") return <NewDevice user={user} unlinked={device} />;
  return (
    <LinkedContext value={{ user, linked: device, households: me.households }}>
      <Approvals>
        <SignedIn user={user} me={me} />
        <NewerIdentity />
      </Approvals>
    </LinkedContext>
  );
}
