import type { Plan } from "../data/model";
import { cad, PLANS } from "../data/plans";
import type { Room, RoomFlow } from "../data/reports";
import { dateParts, fmtDate } from "../lib/dates";
import { Icon } from "../ui/Icon";

export const roomKey = ({ plan, userId }: { plan: Plan; userId: string }) => `${plan} ${userId}`;

interface Props {
  room: Room;
  title: string;
  canEdit: boolean;
  onEnter: () => void;
  onOpenMenu: (anchor: Element) => void;
}

const sum = (flows: RoomFlow[]) => flows.reduce((total, { amount }) => total + amount, 0);

export function RoomCard({ room, title, canEdit, onEnter, onOpenMenu }: Props) {
  const { label, name } = PLANS[room.plan];
  return (
    <article className="card asset-card" aria-label={title}>
      <header>
        <span className="group-icon">
          <Icon name="gauge" size={16} />
        </span>
        <div className="acct-text">
          <h3>{label}</h3>
          <span className="muted">{name}</span>
        </div>
        <button
          type="button"
          className="icon-btn"
          data-menu-for={roomKey(room)}
          aria-label={`Actions for ${title}`}
          aria-haspopup="menu"
          onClick={(e) => onOpenMenu(e.currentTarget)}
        >
          <Icon name="more" />
        </button>
      </header>
      {room.now ? (
        <Counted plan={room.plan} now={room.now} />
      ) : (
        <>
          <p className="asset-notes">
            Enter the room there was on one day. MoneyMap keeps count from then on.
          </p>
          {canEdit && (
            <button type="button" className="btn btn-secondary" onClick={onEnter}>
              Enter room
            </button>
          )}
        </>
      )}
    </article>
  );
}

function Counted({ plan, now }: { plan: Plan; now: NonNullable<Room["now"]> }) {
  const contributed = sum(now.contributions);
  const withdrawn = sum(now.withdrawals);
  const over = -now.left;
  const isTaxed = over > now.buffer;
  const used =
    now.start > 0 ? Math.min(100, (contributed / now.start) * 100) : contributed ? 100 : 0;
  const { next } = now;
  return (
    <>
      <div className="asset-value">
        <strong className={over > 0 ? "is-loss" : ""}>{cad(Math.abs(now.left))}</strong>
        <span className="muted">{over > 0 ? "over your limit" : "room left"}</span>
      </div>
      <div className="asset-loan">
        <div className={`equity-bar ${over > 0 ? "is-over" : ""}`}>
          <span style={{ width: `${used}%` }} />
        </div>
        <div className="asset-facts">
          <span>{cad(contributed)} put in</span>
          <span className="muted">
            of {cad(now.start)} since {fmtDate(now.from)}
          </span>
        </div>
      </div>
      {over > 0 && (
        <p className="callout callout-warning">
          <Icon name="alert" size={16} />
          <span>
            {isTaxed
              ? `The CRA charges 1% a month on the part above ${now.buffer ? `the ${cad(now.buffer)} you may go over by` : "your limit"} until you take it out.`
              : `You may go over by ${cad(now.buffer)} without tax, but can’t deduct that part yet.`}
          </span>
        </p>
      )}
      {now.dueFromYear !== null && (
        <p className="callout callout-info">
          <Icon name="info" size={16} />
          <span>
            Your notice of assessment for {now.dueFromYear} should have come. Enter the new limit
            that’s on it.
          </span>
        </p>
      )}
      <dl className="facts">
        {now.lifetimeLeft !== null && <Fact label="Left for life">{cad(now.lifetimeLeft)}</Fact>}
        {withdrawn > 0 && (
          <Fact
            label="Taken out this year"
            note={plan === "tfsa" ? "Becomes room again on January 1" : "Doesn’t become room again"}
          >
            {cad(withdrawn)}
          </Fact>
        )}
        {next && (
          <Fact label={`Room on ${fmtDate(next.on)}`} note={nextNote(next)}>
            {cad(next.amount)}
          </Fact>
        )}
      </dl>
    </>
  );
}

type Next = NonNullable<NonNullable<Room["now"]>["next"]>;

function nextNote({ on, newLimit, carriedOver, isCapped, isEstimated }: Next) {
  if (isCapped) return "Up to your lifetime limit";
  const [year] = dateParts(on);
  const limit = `${cad(newLimit)} new${isEstimated ? ` if the ${year} limit stays the same` : ""}`;
  return carriedOver > 0 ? `${limit}, ${cad(carriedOver)} carried over` : limit;
}

const Fact = ({ label, note, children }: { label: string; note?: string; children: string }) => (
  <div>
    <dt>
      {label}
      {note && <small>{note}</small>}
    </dt>
    <dd>{children}</dd>
  </div>
);
