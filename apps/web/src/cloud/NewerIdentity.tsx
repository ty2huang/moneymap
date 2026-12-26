import { timestampDate } from "@bufbuild/protobuf/wkt";
import { givesUp } from "@moneymap/client/cloud/deviceWords";
import { ago } from "@moneymap/client/lib/dates";
import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { useIsPageInUse } from "../ui/inUse";
import { SomeoneElse, useApprovals } from "./Approvals";
import { onceSaved } from "./onceSaved";
import { useDevicesChange, useLinked, useLookAtDevices } from "./useDevices";

// Asks whether it was this person who signed in on another device and set up their devices again there.
export function NewerIdentity() {
  const { user, linked } = useLinked();
  const lookAgain = useLookAtDevices(user.id);
  const { change, isSaving } = useDevicesChange();
  const approvals = useApprovals();
  const isPageInUse = useIsPageInUse();
  const [isAsking, setIsAsking] = useState(false);
  const [dismissedAt, setDismissedAt] = useState<number>();
  // Once this person said that it was them, and each of the two is let in by other households.
  const [joinsAt, setJoinsAt] = useState<number>();
  // Once this person said so: which households let them in.
  const [someoneElseIn, setSomeoneElseIn] = useState<string[]>();
  if (someoneElseIn) {
    return <SomeoneElse households={someoneElseIn} onClose={() => setSomeoneElseIn(undefined)} />;
  }
  if (!linked.newerIdentityAt) {
    if (isAsking) setIsAsking(false);
    return null;
  }

  const at = timestampDate(linked.newerIdentityAt);
  if (dismissedAt === at.getTime()) return null;
  if (!isAsking) {
    if (isPageInUse || approvals.isAsking) return null;
    setIsAsking(true);
  }
  const close = () => {
    setDismissedAt(at.getTime());
    setIsAsking(false);
  };
  const joinIt = () =>
    onceSaved("approve this device", () =>
      change({
        async save(own) {
          await own.leaveIdentity(linked);
          // This page goes on with the records until then, and anything typed there would be lost.
          await lookAgain();
        },
      }),
    );
  // Also if it was them. The other device then offers to be approved from this one.
  const keepThis = (wasMe: boolean) =>
    change({
      save: (own) => own.keepIdentity(),
      ...(wasMe && { done: "Now sign in on the other device again" }),
      onSaved() {
        close();
        if (!wasMe) setSomeoneElseIn(linked.newerIdentityHouseholds);
      },
    });
  const isJoining = joinsAt === at.getTime();
  if (linked.isReplaced || isJoining) {
    return (
      <Dialog
        title="Use this device too?"
        size="sm"
        cancelLabel="Not now"
        submitLabel="Approve this device"
        isBusy={isSaving}
        onSubmit={joinIt}
        onClose={close}
      >
        <p className="confirm-text">
          Another of your devices took over from this one {ago(at)}. To use both, approve this one
          from there.{givesUp(linked.ownIdentityHouseholds)}
        </p>
        <button
          type="button"
          className="link"
          disabled={isSaving}
          onClick={() => keepThis(isJoining)}
        >
          {isJoining ? "Approve the other one from here instead" : "It wasn’t me"}
        </button>
      </Dialog>
    );
  }
  // This device's identity is let in somewhere too then.
  const areBothIn = !!linked.newerIdentityHouseholds.length;
  return (
    <Dialog
      title="Was this you?"
      size="sm"
      cancelLabel="It was me"
      submitLabel="It wasn’t me"
      isBusy={isSaving}
      onSubmit={() => keepThis(false)}
      onCancel={() => (areBothIn ? setJoinsAt(at.getTime()) : keepThis(true))}
      onClose={close}
    >
      <p className="confirm-text">
        Someone signed in as you {ago(at)} and set up your devices again without this device.
        {!areBothIn && " If it was you, sign in there again and approve it from this one."}
      </p>
    </Dialog>
  );
}
