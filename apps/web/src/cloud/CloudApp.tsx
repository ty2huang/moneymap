import type { ReactNode } from "react";
import { Toasts } from "../ui/toast";
import { DeviceGate } from "./DeviceGate";
import { openedInvite } from "./invite";
import { isLate, Opening } from "./Opening";
import { SignIn } from "./SignIn";
import { useMe } from "./useMe";

export function CloudApp() {
  const query = useMe();
  const me = query.data;
  let page: ReactNode;
  if (me === undefined) page = <Opening isLate={isLate(query)} />;
  else if (!me?.user) page = <SignIn isInvited={openedInvite() !== null} />;
  else page = <DeviceGate key={me.user.id} user={me.user} me={me} isMeLate={isLate(query)} />;
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}
