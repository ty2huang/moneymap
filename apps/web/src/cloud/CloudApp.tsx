import { PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import type { ReactNode } from "react";
import { Toasts } from "../ui/toast";
import { DeviceGate } from "./DeviceGate";
import { openedInvite } from "./invite";
import { Opening } from "./Opening";
import { SignIn } from "./SignIn";
import { useMe } from "./useMe";

export function CloudApp() {
  const { data: me, failureCount } = useMe();
  let page: ReactNode;
  if (me === undefined) page = <Opening isLate={failureCount >= PATIENT_RETRIES} />;
  else if (!me?.user) page = <SignIn isInvited={openedInvite() !== null} />;
  else page = <DeviceGate key={me.user.id} user={me.user} me={me} />;
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}
