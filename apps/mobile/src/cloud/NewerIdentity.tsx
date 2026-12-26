import { timestampDate } from "@bufbuild/protobuf/wkt";
import { givesUp } from "@moneymap/client/cloud/deviceWords";
import { ago } from "@moneymap/client/lib/dates";
import { useState } from "react";
import { losingText } from "../household/leave";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { useIsAppInUse } from "../ui/inUse";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { SomeoneElse, useApprovals } from "./Approvals";
import { lookAtDevices, useDevicesChange, useLinked } from "./useDevices";

// Asks whether it was this person who signed in on another device and set up their devices again there.
export function NewerIdentity() {
  const { user, linked } = useLinked();
  const { change, isSaving } = useDevicesChange();
  const approvals = useApprovals();
  const isAppInUse = useIsAppInUse();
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
    if (isAppInUse || approvals.isAsking) return null;
    setIsAsking(true);
  }
  const close = () => {
    setDismissedAt(at.getTime());
    setIsAsking(false);
  };
  function joinIt() {
    const join = () =>
      change({
        async save(own) {
          await own.leaveIdentity(linked);
          // The app goes on with the records until then, and anything typed there would be lost.
          await lookAtDevices(user.id);
        },
      });
    const text = losingText();
    if (!text) return join();
    confirm({
      title: "Lose your changes?",
      text,
      action: "Go on",
      isDanger: true,
      onConfirm: join,
    });
  }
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
      <Sheet title="Use this phone too?" isBusy={isSaving} onClose={close}>
        <SheetBody>
          <Txt color={colors.text2}>
            Another of your devices took over from this one {ago(at)}. To use both, approve this one
            from there.{givesUp(linked.ownIdentityHouseholds)}
          </Txt>
          <TextLink
            label={isJoining ? "Approve the other one from here instead" : "It wasn’t me"}
            isDisabled={isSaving}
            onPress={() => keepThis(isJoining)}
          />
          <ButtonRow>
            <Button label="Not now" look="secondary" isDisabled={isSaving} onPress={close} />
            <Button label="Approve this phone" isDisabled={isSaving} onPress={joinIt} />
          </ButtonRow>
        </SheetBody>
      </Sheet>
    );
  }
  // This device's identity is let in somewhere too then.
  const areBothIn = !!linked.newerIdentityHouseholds.length;
  return (
    <Sheet title="Was this you?" isBusy={isSaving} onClose={close}>
      <SheetBody>
        <Txt color={colors.text2}>
          Someone signed in as you {ago(at)} and set up your devices again without this phone.
          {!areBothIn && " If it was you, sign in there again and approve it from this one."}
        </Txt>
        <ButtonRow>
          <Button
            label="It was me"
            look="secondary"
            isDisabled={isSaving}
            onPress={() => (areBothIn ? setJoinsAt(at.getTime()) : keepThis(true))}
          />
          <Button label="It wasn’t me" isDisabled={isSaving} onPress={() => keepThis(false)} />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}
