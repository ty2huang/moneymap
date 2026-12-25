import type { Plan } from "@moneymap/client/data/model";
import { cad, PLANS } from "@moneymap/client/data/plans";
import type { Room, RoomFlow } from "@moneymap/client/data/reports";
import { dateParts, fmtDate, todayISO } from "@moneymap/client/lib/dates";
import type { ReactNode } from "react";
import { Avatar } from "../app/Avatar";
import { useHousehold, useHouseholdState } from "../app/household";
import { Icon } from "../ui/Icon";
import { Tipped } from "../ui/Tip";

type Now = NonNullable<Room["now"]>;

export const roomKey = ({ plan, userId }: { plan: Plan; userId: string }) => `${plan} ${userId}`;

const MOST_IN_TIP = 8;

const sum = (flows: RoomFlow[]) => flows.reduce((total, { amount }) => total + amount, 0);
const yearOf = (date: string) => dateParts(date)[0];
// The year only shows if it isn't this one.
const dayText = (date: string) =>
  yearOf(date) === yearOf(todayISO())
    ? fmtDate(date, { month: "short", day: "numeric" })
    : fmtDate(date);

// An RRSP can go over by a bit before it's taxed.
function toneOf({ left, buffer }: Now) {
  if (left >= 0) return "";
  return -left <= buffer ? "is-warn" : "is-over";
}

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
  const places = [...accounts.values()]
    .filter((a) => a.type === plan && a.ownerId === userId && !a.disabledOn)
    .map((a) => a.institution || a.name);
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
            {[...new Set(places)].join(", ") || `No ${PLANS[plan].label} in MoneyMap`}
          </div>
        </div>
        {now ? (
          <div className={`room-left ${toneOf(now)}`}>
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
          {now.left < 0 && <OverNote plan={plan} now={now} />}
          <Facts plan={plan} now={now} />
        </>
      )}
    </section>
  );
}

function Meter({ now }: { now: Now }) {
  const used = now.start > 0 ? Math.min(1, sum(now.contributions) / now.start) : 1;
  return (
    <div className={`room-meter ${toneOf(now)}`} aria-hidden="true">
      <span style={{ width: `${used * 100}%` }} />
    </div>
  );
}

function OverNote({ plan, now }: { plan: Plan; now: Now }) {
  const { buffer } = now;
  const over = -now.left;
  let text = "CRA taxes the excess 1% a month until it’s withdrawn.";
  if (plan === "fhsa") {
    text = "CRA taxes the excess 1% a month, until it’s withdrawn or next year’s room covers it.";
  } else if (buffer) {
    text =
      over <= buffer
        ? `Within the ${cad(buffer)} CRA allows. Past that, the excess is taxed 1% a month.`
        : `${cad(over - buffer)} is past the ${cad(buffer)} CRA allows, and taxed 1% a month.`;
  }
  return (
    <p className={`room-note ${toneOf(now)}`}>
      <Icon name="alert" size={14} />
      <span>{text}</span>
    </p>
  );
}

function Facts({ plan, now }: { plan: Plan; now: Now }) {
  const entry = useHouseholdState((s) => s.records.roomEntry.get(now.entryId));
  const contributed = sum(now.contributions);
  const withdrawn = sum(now.withdrawals);
  const { next, lifetimeLeft } = now;
  const isCarried = entry && entry.asOf !== now.from;
  return (
    <dl className="room-facts">
      <Fact
        label={`Room on ${dayText(now.from)}`}
        tip={
          isCarried &&
          `Carried forward from the ${cad(entry.amount)} entered for ${dayText(entry.asOf)}: each January’s limit and the year before’s withdrawals added, and contributions taken off.`
        }
      >
        {cad(now.start)}
      </Fact>
      <Fact label="Contributed" tip={<Flows title="Contributions" flows={now.contributions} />}>
        {contributed ? cad(contributed) : null}
      </Fact>
      {plan === "tfsa" && (
        <Fact
          label="Withdrawn"
          tip={
            <>
              {next && withdrawn > next.comesBack && (
                <span className="tip-row">
                  {cad(withdrawn - next.comesBack)} took off the excess, so it doesn’t come back.
                </span>
              )}
              {next && next.comesBack > 0 && (
                <span className="tip-row">
                  {cad(next.comesBack)} comes back on {fmtDate(next.on)}.
                </span>
              )}
              <Flows title="Withdrawals" flows={now.withdrawals} />
            </>
          }
        >
          {withdrawn ? cad(withdrawn) : null}
        </Fact>
      )}
      {lifetimeLeft !== null && <Fact label="Lifetime left">{cad(lifetimeLeft)}</Fact>}
      {next && (
        <Fact label={`On ${fmtDate(next.on)}`} tip={<NextTip plan={plan} now={now} next={next} />}>
          {cad(next.amount)}
        </Fact>
      )}
      {plan === "rrsp" && entry && <NextNotice now={now} year={yearOf(entry.asOf)} />}
    </dl>
  );
}

function NextNotice({ now, year }: { now: Now; year: number }) {
  if (now.dueFromYear !== null) {
    return (
      <Fact
        label="Next update"
        tip={`The ${now.dueFromYear} notice of assessment has the new room.`}
      >
        <span className="is-due">Due now</span>
      </Fact>
    );
  }
  return (
    <Fact
      label="Next update"
      tip={`From the ${year} notice of assessment, which CRA sends once the return is filed.`}
    >
      Spring {year + 1}
    </Fact>
  );
}

interface NextProps {
  plan: Plan;
  now: Now;
  next: NonNullable<Now["next"]>;
}

function NextTip({ plan, now, next }: NextProps) {
  const year = yearOf(next.on);
  const isOver = now.left < 0;
  const isTfsa = plan === "tfsa";
  const carried = isTfsa ? now.left : next.carriedOver;
  return (
    <>
      {isOver ? (
        <TipLine label="Over today">{cad(now.left)}</TipLine>
      ) : (
        <TipLine label={isTfsa ? "Left today" : "Carried over"}>{cad(carried)}</TipLine>
      )}
      <TipLine label={`${year} limit`}>+{cad(next.newLimit)}</TipLine>
      {next.comesBack > 0 && (
        <TipLine label={`Comes back from ${year - 1}`}>+{cad(next.comesBack)}</TipLine>
      )}
      {next.isEstimated && (
        <span className="tip-row">
          The {year} limit isn’t set yet, so this uses the {year - 1} one.
        </span>
      )}
      {next.isCapped && <span className="tip-row">Cut to what’s left of the lifetime limit.</span>}
      {!isTfsa && now.left > next.carriedOver && (
        <span className="tip-row">Only {cad(next.newLimit)} of what’s left carries over.</span>
      )}
    </>
  );
}

function Flows({ title, flows }: { title: string; flows: RoomFlow[] }) {
  const newest = [...flows].sort((a, b) => (a.date < b.date ? 1 : -1));
  const others = newest.length - MOST_IN_TIP;
  return (
    <>
      <span className="tip-row">
        <strong>{title}</strong>
      </span>
      {newest.slice(0, MOST_IN_TIP).map(({ transferId, date, amount }) => (
        <TipLine key={transferId} label={dayText(date)}>
          {cad(amount)}
        </TipLine>
      ))}
      {others > 0 && <span className="tip-row">and {others} more</span>}
    </>
  );
}

const TipLine = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className="tip-line">
    <span>{label}</span>
    <b>{children}</b>
  </span>
);

interface FactProps {
  label: string;
  tip?: ReactNode;
  // Null is none.
  children: ReactNode;
}

function Fact({ label, tip, children }: FactProps) {
  const value = children ?? "None";
  return (
    <div>
      <dt>{label}</dt>
      <dd>{tip && children !== null ? <Tipped tip={tip}>{value}</Tipped> : value}</dd>
    </div>
  );
}
