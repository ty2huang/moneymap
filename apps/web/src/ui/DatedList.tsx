import { fmtDate } from "../lib/dates";
import { Icon } from "./Icon";

export interface DatedItem {
  id: string;
  date: string;
  text: string;
  note: string;
  onDelete?: () => void;
  deleteLabel?: string;
}

// The latest first. Those on the same day keep their order.
export function DatedList({ items }: { items: DatedItem[] }) {
  if (!items.length) return <p className="confirm-text">There’s nothing here yet.</p>;
  const inOrder = [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return (
    <ul className="dated-list">
      {inOrder.map(({ id, date, text, note, onDelete, deleteLabel }) => (
        <li key={id}>
          <span>
            {fmtDate(date)}
            <small>{note}</small>
          </span>
          <strong>{text}</strong>
          {onDelete && (
            <button type="button" className="icon-btn" aria-label={deleteLabel} onClick={onDelete}>
              <Icon name="trash" size={16} />
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
