import { fmtDate } from "@moneymap/client/lib/dates";
import { Icon } from "./Icon";

export interface DatedItem {
  id: string;
  date: string;
  text: string;
  // Where it came from, which only shows if any of them has one.
  note?: string;
  onDelete?: () => void;
  deleteLabel?: string;
}

interface Props {
  title: string;
  // What the amounts are, such as "Value".
  amount: string;
  items: DatedItem[];
}

// The latest first. Those on the same day keep their order.
export function DatedList({ title, amount, items }: Props) {
  const inOrder = [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const canDelete = items.some(({ onDelete }) => onDelete);
  const hasNotes = items.some(({ note }) => note);
  return (
    <section className="history" aria-label={title}>
      <h3>{title}</h3>
      {items.length ? (
        <table className="table table-compact">
          <thead>
            <tr>
              <th>Date</th>
              {hasNotes && <th>Source</th>}
              <th className="num">{amount}</th>
              {canDelete && (
                <th className="col-delete">
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {inOrder.map(({ id, date, text, note, onDelete, deleteLabel }) => (
              <tr key={id}>
                <td>{fmtDate(date)}</td>
                {hasNotes && <td className="muted">{note}</td>}
                <td className="num">{text}</td>
                {canDelete && (
                  <td className="col-delete">
                    {onDelete && (
                      <button
                        type="button"
                        className="icon-btn"
                        aria-label={deleteLabel}
                        title="Delete"
                        onClick={onDelete}
                      >
                        <Icon name="trash" size={14} />
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="confirm-text">There’s nothing here yet.</p>
      )}
    </section>
  );
}
