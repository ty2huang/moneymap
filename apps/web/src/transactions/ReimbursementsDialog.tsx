/*
 * Links a deposit with the spending it pays back. It works from either side: opened on a deposit it lists expenses, opened on an
 * expense it lists deposits. Each link has its own amount, because one deposit can pay back several expenses, and an expense can
 * be paid back in parts.
 */
import { useRef, useState } from "react";
import { fmtDate } from "../lib/dates";
import { centsText, currencySymbol, money, parseMoney } from "../lib/money";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Amount } from "./columns";
import { REFUNDS } from "./LinkPill";
import type { LinkOption } from "./links";
import type { TransactionRow } from "./rows";

interface Props {
  row: TransactionRow;
  options: LinkOption[];
  canEdit: boolean;
  accountName: (id: string) => string;
  /** The id of the category, not the subcategory. */
  categoryOf: (row: TransactionRow) => string | undefined;
  onSave: (picked: ReadonlyMap<string, number>) => void;
  onClose: () => void;
}

export function ReimbursementsDialog(props: Props) {
  const { row, canEdit, accountName, categoryOf, onSave, onClose } = props;
  /* As they were when it opened. The server checks again when it's saved, in case someone changes them meanwhile. */
  const [options] = useState(props.options);
  /* What's ticked: id → the text in its amount box. */
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(
    () => new Map(options.filter((x) => x.here).map((x) => [x.id, centsText(x.here)])),
  );
  const [q, setQ] = useState("");
  const [isAll, setIsAll] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const isExpense = row.type === "expense";
  const size = row.amount ?? 0;
  const m = (cents: number) => money(cents, row.currency);
  const amountOf = (text: string) => Math.max(0, parseMoney(text)?.cents ?? 0);
  const total = [...picked.values()].reduce((sum, text) => sum + amountOf(text), 0);
  /* An expense needs what's marked reimbursable; a deposit can be spread until it's used up. */
  const target = isExpense ? row.reimbursable || size : size;

  /** What's likely: expenses owed back, or refunds and uncategorized deposits with money left. */
  function isLikely(x: LinkOption) {
    if (picked.has(x.id) || x.here) return true;
    if (!x.expected || !canEdit) return false; /* viewers only see what's linked */
    return !isExpense || x.linked > 0 || !x.categoryId || categoryOf(x) === REFUNDS;
  }
  const isExact = (x: LinkOption) => !x.here && x.expected === target - row.linked;
  const aboutOf = (x: TransactionRow) =>
    [fmtDate(x.date), x.description, accountName(x.accountId)].filter(Boolean).join(" · ");
  const query = q.trim().toLowerCase();
  const listed = options
    .filter((x) => (isAll || isLikely(x)) && (x.free > 0 || x.here))
    .filter((x) =>
      [x.payee, x.description, accountName(x.accountId), m(x.amount ?? 0)].some((s) =>
        s.toLowerCase().includes(query),
      ),
    )
    .sort(
      (a, b) =>
        Number(b.here > 0) - Number(a.here > 0) ||
        Number(isExact(b)) - Number(isExact(a)) ||
        b.date.localeCompare(a.date),
    );

  const focusAmount = (id: string) =>
    setTimeout(() =>
      list.current?.querySelector<HTMLElement>(`[data-id="${id}"] .link-amount .input`)?.focus(),
    );
  function pick(id: string, text: string | null) {
    const next = new Map(picked);
    if (text === null) next.delete(id);
    else next.set(id, text);
    setPicked(next);
    setError(null);
  }
  function tick(x: LinkOption, isOn: boolean) {
    if (!isOn) {
      pick(x.id, null);
      return;
    }
    /* Suggests what's still owed, up to what's left to link. */
    const suggestion = Math.min(Math.max(0, target - total), x.expected || x.free);
    pick(x.id, suggestion ? centsText(suggestion) : "");
    if (!suggestion) focusAmount(x.id);
  }

  function submit() {
    const fail = (id: string, message: string) => {
      setQ(""); /* the search may be hiding it */
      setError({ id, message });
      focusAmount(id);
    };
    for (const [id, text] of picked) {
      const free = options.find((x) => x.id === id)?.free ?? 0;
      if (!amountOf(text)) return fail(id, "Enter how much, or untick it.");
      if (amountOf(text) > free) {
        const isLeft = isExpense
          ? "of this deposit is available"
          : "of this can still be paid back";
        return fail(id, `Only ${m(free)} ${isLeft}.`);
      }
    }
    const last = [...picked.keys()].at(-1);
    if (last && total > size) {
      const what = isExpense ? "you spent" : "you received";
      return fail(last, `These add up to ${m(total)}, more than the ${m(size)} ${what}.`);
    }
    onSave(new Map([...picked].map(([id, text]) => [id, amountOf(text)])));
  }

  const rest = target - total;
  const summary: [label: string, cents: number, tone: string][] = isExpense
    ? [
        ["Reimbursable", Math.max(target, total), ""],
        ["Paid back", total, ""],
        ["Still owed", Math.max(0, rest), rest > 0 ? "is-owed" : "is-done"],
      ]
    : [
        ["Received", size, ""],
        ["Linked", total, ""],
        [
          rest < 0 ? "Too much" : "Not linked",
          Math.abs(rest),
          rest < 0 ? "is-over" : rest ? "" : "is-done",
        ],
      ];
  const others = isExpense ? "income" : "expenses";
  const emptyText = !canEdit
    ? "Nothing is linked yet."
    : isExpense
      ? "No reimbursements are waiting to be linked. When the money arrives, add it as income, then link it here."
      : "Nothing is owed back right now. Show all expenses to pick an expense that isn’t marked reimbursable yet.";
  const leftOf = (x: LinkOption) =>
    isExpense
      ? `${m(x.expected)} available`
      : x.reimbursable
        ? `${m(x.expected)} owed back`
        : `${m(x.free)} spent`;
  const title = canEdit
    ? isExpense
      ? "Link reimbursements"
      : "What does this pay back?"
    : isExpense
      ? "Reimbursements"
      : "What this pays back";

  return (
    <Dialog
      title={title}
      size="lg"
      submitLabel={canEdit ? "Save links" : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="link-subject">
        <div className="link-text">
          <strong>{row.payee || "No name"}</strong>
          <small>{aboutOf(row)}</small>
        </div>
        <strong>
          <Amount row={row} />
        </strong>
      </div>
      {canEdit && (
        <div className="link-tools">
          <div className="search">
            <Icon name="search" size={16} />
            <input
              className="input"
              type="search"
              placeholder={`Search ${others}`}
              aria-label={`Search ${others}`}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
          <label className="check">
            <input type="checkbox" checked={isAll} onChange={(e) => setIsAll(e.target.checked)} />{" "}
            Show all {others}
          </label>
        </div>
      )}
      <ul className="link-list" ref={list}>
        {!listed.length && <li className="link-empty">{q ? "No matches." : emptyText}</li>}
        {listed.map((x) => {
          const text = picked.get(x.id);
          const isOn = text !== undefined;
          const name = x.payee || "No name";
          return (
            <li key={x.id} data-id={x.id} className={`link-row ${isOn ? "is-on" : ""}`}>
              {/* biome-ignore lint/a11y/noLabelWithoutControl: viewers have nothing to tick */}
              <label className="link-main">
                {canEdit && (
                  <input
                    type="checkbox"
                    checked={isOn}
                    onChange={(e) => tick(x, e.target.checked)}
                  />
                )}
                <span className="link-text">
                  <strong>
                    {name}
                    {isExact(x) && (
                      <>
                        {" "}
                        <span className="badge badge-custom">Same amount</span>
                      </>
                    )}
                  </strong>
                  <small>{aboutOf(x)}</small>
                </span>
                <span className="link-left">
                  {canEdit ? leftOf(x) : <strong>{m(x.here)}</strong>}
                </span>
              </label>
              {canEdit && (
                <div className="input-group link-amount">
                  <span className="input-addon">{currencySymbol(row.currency)}</span>
                  <input
                    className="input"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-label={`Amount linked to ${name}`}
                    placeholder="0.00"
                    value={text ?? ""}
                    onChange={(e) => pick(x.id, e.target.value.trim() ? e.target.value : null)}
                  />
                </div>
              )}
              {error?.id === x.id && (
                <p className="link-error" role="alert">
                  {error.message}
                </p>
              )}
            </li>
          );
        })}
      </ul>
      <div className="link-summary" role="status">
        <div className="equity-bar">
          <span style={{ width: `${Math.min(100, (total / target) * 100)}%` }} />
        </div>
        <dl>
          {summary.map(([label, cents, tone]) => (
            <div key={label} className={tone}>
              <dt>{label}</dt>
              <dd>{m(cents)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Dialog>
  );
}
