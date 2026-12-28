import { makeBook } from "@moneymap/client/categories/book";
import { fetchRecordHistory } from "@moneymap/client/data/reports";
import { eventsOf, type HistoryEvent, type Line } from "@moneymap/client/history/events";
import { ago, fmtMoment } from "@moneymap/client/lib/dates";
import { Avatar } from "../app/Avatar";
import {
  useHomeCurrency,
  useHousehold,
  useHouseholdClock,
  useHouseholdState,
} from "../app/household";
import { useAnswer } from "../app/useReport";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";

interface Props {
  id: string;
  name: string;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

const VERBS: Record<HistoryEvent["what"], string> = {
  added: "added it",
  changed: "changed it",
  deleted: "deleted it",
  restored: "restored it",
};

export function ChangeHistory({ id, name, ...dialog }: Props) {
  const { people } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const isLive = useHouseholdState((s) => s.status === "live");
  const home = useHomeCurrency();
  const { data, isError } = useAnswer(["history", id], (client) => fetchRecordHistory(client, id));
  const book = makeBook(records.category, "default");
  const events = data && eventsOf(id, data, { records, book, people, home });
  // Categories that every household starts with weren't added by anyone.
  const isUntouched = events?.length === 0 && !data?.hasOlder;
  return (
    <Dialog title="Change history" description={name} {...dialog}>
      {events ? (
        <ol className="changes">
          {events.map((event) => (
            <Event key={event.id} event={event} />
          ))}
          {isUntouched && <li className="changes-note">No changes yet.</li>}
          {data.hasOlder && <li className="changes-note">Older changes aren’t shown.</li>}
        </ol>
      ) : (
        <p className="changes-note" role="status">
          {!isLive
            ? "This shows once you’re connected to your home server again."
            : isError
              ? "Your home server couldn’t show this. It may need an update."
              : "Loading…"}
        </p>
      )}
    </Dialog>
  );
}

function Event({ event: { userId, at, what, lines } }: { event: HistoryEvent }) {
  const { people } = useHousehold();
  const { clock } = useHouseholdClock();
  const person = people.find((p) => p.userId === userId) ?? {
    userId,
    name: "Former member",
    role: "viewer",
  };
  return (
    <li className="change">
      <Avatar person={person} size={28} />
      <div className="change-text">
        <div className="change-head">
          <span>
            <strong>{person.name}</strong> {VERBS[what]}
          </span>
          <time dateTime={at.toISOString()} title={fmtMoment(at, clock)}>
            {ago(at)}
          </time>
        </div>
        {lines.length > 0 && (
          <dl>
            {lines.map((line) => (
              <div key={line.id}>
                <dt>{line.label}</dt>
                <dd>
                  <Values {...line} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  );
}

function Values({ from, to }: Line) {
  return (
    <>
      {from !== undefined && (
        <>
          <span className="sr-only">{to === undefined ? "Removed: " : "From "}</span>
          {from ? <del>{from}</del> : <Blank />}
        </>
      )}
      {from !== undefined && to !== undefined && (
        <>
          <Icon name="arrowRight" size={13} />
          <span className="sr-only"> to </span>
        </>
      )}
      {to !== undefined && (to ? <span>{to}</span> : <Blank />)}
    </>
  );
}

const Blank = () => <span className="muted">Empty</span>;

export const HistoryButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn btn-ghost btn-sm" onClick={onClick}>
    <Icon name="history" size={14} /> History
  </button>
);
