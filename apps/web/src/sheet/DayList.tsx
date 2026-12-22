/* What phones show instead of the spreadsheet: a list by day, newest first. */
import { type ReactNode, useState } from "react";
import { daysSince, fmtDate } from "../lib/dates";
import { Icon, type IconName } from "../ui/Icon";

export interface DayItem {
  icon: IconName;
  title: string;
  detail: string;
  amount: ReactNode;
  extra: ReactNode;
}

interface Props<R> {
  rows: R[];
  itemOf: (row: R) => DayItem;
  onOpen: (row: R) => void;
  /** A row that has to be in the list, even if it's far down. */
  reveal: string | null;
}

const PAGE = 200;

function dayText(date: string) {
  const n = daysSince(date);
  return n === 0 ? "Today" : n === 1 ? "Yesterday" : fmtDate(date);
}

export function DayList<R extends { id: string; date: string }>(props: Props<R>) {
  const { rows, itemOf, onOpen, reveal } = props;
  const [limit, setLimit] = useState(PAGE);
  const at = reveal ? rows.findIndex((row) => row.id === reveal) : -1;
  if (at >= limit) setLimit(at + PAGE);

  const days = new Map<string, R[]>();
  for (const row of rows.slice(0, limit)) {
    const day = days.get(row.date);
    if (day) day.push(row);
    else days.set(row.date, [row]);
  }
  return (
    <>
      {[...days].map(([date, list]) => (
        <section key={date} className="day">
          <h2>{dayText(date)}</h2>
          <ul className="card">
            {list.map((row) => {
              const item = itemOf(row);
              return (
                <li key={row.id} className="day-item">
                  <button
                    type="button"
                    className="day-open"
                    id={`day-${row.id}`}
                    onClick={() => onOpen(row)}
                  >
                    <span className="group-icon">
                      <Icon name={item.icon} size={16} />
                    </span>
                    <span className="day-text">
                      <strong>{item.title}</strong>
                      <small>{item.detail}</small>
                    </span>
                    <span className="day-amount">{item.amount}</span>
                  </button>
                  {item.extra}
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {rows.length > limit && (
        <button type="button" className="btn btn-secondary" onClick={() => setLimit(limit + PAGE)}>
          Show earlier
        </button>
      )}
    </>
  );
}
