import type { CategoryBook } from "@moneymap/client/categories/book";
import { money } from "@moneymap/client/lib/money";
import type { IconName } from "@moneymap/client/look/icons";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { Icon } from "../ui/Icon";

// The id of a built-in category.
export const REFUNDS = "income.refunds";

interface Props {
  row: TransactionRow;
  book: CategoryBook;
  canEdit: boolean;
  isOnPhone?: boolean;
  onOpen: (id: string) => void;
}

export function LinkPill({ row, book, canEdit, isOnPhone = false, onOpen }: Props) {
  const m = (cents: number) => money(cents, row.currency);
  const pill = (tone: string, icon: IconName | null, label: string, title: string) => (
    <button
      type="button"
      className={`pill ${tone}`}
      tabIndex={isOnPhone ? 0 : -1}
      aria-label={title}
      title={title}
      onClick={() => onOpen(row.id)}
    >
      {icon && <Icon name={icon} size={12} />}
      {label}
    </button>
  );
  if (row.reimbursable) {
    if (!row.owed) {
      return pill(
        "is-done",
        "check",
        "Paid back",
        "Paid back in full. See the linked reimbursements.",
      );
    }
    const what = canEdit ? "Link" : "See";
    const label = row.linked ? `${m(row.owed)} left` : "Owed";
    return pill("is-owed", null, label, `${m(row.owed)} still owed back. ${what} reimbursements.`);
  }
  if (row.type !== "income" || !row.amount) return null;
  if (row.linked) {
    const label = isOnPhone ? `Pays back ${m(row.linked)}` : "Linked";
    return pill(
      "is-linked",
      "link",
      label,
      `${m(row.linked)} of this pays back expenses. See which.`,
    );
  }
  if (!canEdit || book.categoryOf(row.categoryId)?.id !== REFUNDS) return null;
  return pill("is-open", "link", "Link", "Link this to the expenses it pays back");
}
