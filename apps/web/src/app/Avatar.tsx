import type { Member } from "@moneymap/client/data/model";
import { colorOf, initials } from "@moneymap/client/look/people";
import type { CSSProperties } from "react";

export function Avatar({ person, size = 32 }: { person: Member; size?: number }) {
  const style = {
    "--av": colorOf(person),
    width: size,
    height: size,
    fontSize: Math.round(size * 0.38),
  } as CSSProperties;
  return (
    <span className="avatar" style={style} aria-hidden="true">
      {initials(person.name)}
    </span>
  );
}
