import {
  factsOf,
  overText,
  placesOf,
  type Reason,
  type RoomNow,
  roomKey,
  toneOf,
  usedShare,
} from "@moneymap/client/contributions/rooms";
import type { Plan } from "@moneymap/client/data/model";
import { cad, PLANS } from "@moneymap/client/data/plans";
import type { Room } from "@moneymap/client/data/reports";
import { Avatar } from "../app/Avatar";
import { useHousehold, useHouseholdState } from "../app/household";
import { Icon } from "../ui/Icon";
import { Tipped } from "../ui/Tip";

const TONES = { fine: "", warn: "is-warn", over: "is-over" };

interface Props {
  room: Room;
  canEdit: boolean;
  onUpdate: () => void;
}

export function PersonRoom({ room, canEdit, onUpdate }: Props) {
  const { people } = useHousehold();
  const accounts = useHouseholdState((s) => s.records.account);
  const { plan, userId, now } = room;
  const person = people.find((p) => p.userId === userId);
  const name = person?.name ?? "Former member";
  const places = placesOf(room, accounts.values());
  const over = now && overText(plan, now);
  return (
    <section className="room-row" aria-label={name}>
      <div className="room-top">
        {person ? (
          <Avatar person={person} size={36} />
        ) : (
          <span className="avatar" style={{ width: 36, height: 36 }}>
            ?
          </span>
        )}
        <div className="member-info">
          <div className="member-name">
            <span className="name-text">{name}</span>
          </div>
          <div className="member-email">
            {places.join(", ") || `No ${PLANS[plan].label} in MoneyMap`}
          </div>
        </div>
        {now ? (
          <div className={`room-left ${TONES[toneOf(now)]}`}>
            <strong>{cad(Math.abs(now.left))}</strong>
            <span>{now.left < 0 ? "over" : "left"}</span>
          </div>
        ) : (
          <span className="room-unset">Not set</span>
        )}
        {canEdit && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            data-menu-for={roomKey(room)}
            aria-label={`${now ? "Update" : "Set"} ${name}’s ${PLANS[plan].label} room`}
            onClick={onUpdate}
          >
            {now ? "Update" : "Set room"}
          </button>
        )}
      </div>
      {now && (
        <>
          <Meter now={now} />
          {over && (
            <p className={`room-note ${TONES[toneOf(now)]}`}>
              <Icon name="alert" size={14} />
              <span>{over}</span>
            </p>
          )}
          <Facts plan={plan} now={now} />
        </>
      )}
    </section>
  );
}

const Meter = ({ now }: { now: RoomNow }) => (
  <div className={`room-meter ${TONES[toneOf(now)]}`} aria-hidden="true">
    <span style={{ width: `${usedShare(now) * 100}%` }} />
  </div>
);

function Facts({ plan, now }: { plan: Plan; now: RoomNow }) {
  const entry = useHouseholdState((s) => s.records.roomEntry.get(now.entryId));
  return (
    <dl className="room-facts">
      {factsOf(plan, now, entry).map(({ label, text, isDue, reasons }) => {
        const value = isDue ? <span className="is-due">{text}</span> : text;
        return (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {reasons.length ? (
                <Tipped tip={<Reasons reasons={reasons} />}>{value}</Tipped>
              ) : (
                value
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

const Reasons = ({ reasons }: { reasons: readonly Reason[] }) =>
  reasons.map((reason, i) => {
    if ("label" in reason) {
      return (
        <span key={i} className="tip-line">
          <span>{reason.label}</span>
          <b>{reason.text}</b>
        </span>
      );
    }
    return (
      <span key={i} className="tip-row">
        {"title" in reason ? <strong>{reason.title}</strong> : reason.note}
      </span>
    );
  });
