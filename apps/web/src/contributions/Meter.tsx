import { type RoomNow, toneOf, usedShare } from "@moneymap/client/contributions/rooms";

const TONES = { fine: "", warn: "is-warn", over: "is-over" };
export const toneClass = (now: RoomNow) => TONES[toneOf(now)];

// How much of the room is used. Something beside it has to say it in words.
export const Meter = ({ now }: { now: RoomNow }) => (
  <div className={`room-meter ${toneClass(now)}`} aria-hidden="true">
    <span style={{ width: `${usedShare(now) * 100}%` }} />
  </div>
);
