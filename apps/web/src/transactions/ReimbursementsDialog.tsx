import type { CategoryBook } from "@moneymap/client/categories/book";
import { currencySymbol, money } from "@moneymap/client/lib/money";
import type { LinkChange, LinkOption } from "@moneymap/client/transactions/links";
import {
  aboutLinked,
  isExactMatch,
  leftText,
  listedOptions,
  pickedAlready,
  pickingTexts,
  readPicked,
  suggestedAmount,
  summaryOf,
  withPick,
} from "@moneymap/client/transactions/picking";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { useRef, useState } from "react";
import { RecordDialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { Amount } from "./columns";

interface Props {
  row: TransactionRow;
  options: LinkOption[];
  canEdit: boolean;
  accountName: (id: string) => string;
  book: CategoryBook;
  onSave: (changes: LinkChange[]) => void;
  onClose: () => void;
}

export function ReimbursementsDialog(props: Props) {
  const { row, canEdit, accountName, book, onSave, onClose } = props;
  // Kept from when it opened, so that saving can tell this person's changes from other people's.
  const [options] = useState(props.options);
  const [picked, setPicked] = useState(() => pickedAlready(options));
  const [q, setQ] = useState("");
  const [isAll, setIsAll] = useState(false);
  const [error, setError] = useState<{ id: string; message: string } | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const m = (cents: number) => money(cents, row.currency);
  const listed = listedOptions({ row, options, canEdit, accountName, book }, picked, q, isAll);
  const { title, others, empty } = pickingTexts(row, canEdit);
  const { share, parts } = summaryOf(row, picked);

  const focusAmount = (id: string) =>
    setTimeout(() =>
      list.current?.querySelector<HTMLElement>(`[data-id="${id}"] .link-amount .input`)?.focus(),
    );
  function pick(id: string, text: string | null) {
    setPicked(withPick(picked, id, text));
    setError(null);
  }
  function tick(x: LinkOption, isOn: boolean) {
    if (!isOn) {
      pick(x.id, null);
      return;
    }
    const suggestion = suggestedAmount(row, picked, x);
    pick(x.id, suggestion);
    if (!suggestion) focusAmount(x.id);
  }

  function submit() {
    const read = readPicked({ row, options }, picked);
    if ("problem" in read) {
      setQ("");
      setError(read.problem);
      focusAmount(read.problem.id);
    } else onSave(read.changes);
  }

  const Main = canEdit ? "label" : "div";

  return (
    <RecordDialog
      title={title}
      size="lg"
      submitLabel={canEdit ? "Save links" : undefined}
      onSubmit={submit}
      onClose={onClose}
    >
      <div className="link-subject">
        <div className="link-text">
          <strong>{row.payee || "No name"}</strong>
          <small>{aboutLinked(row, accountName)}</small>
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
        {!listed.length && <li className="link-empty">{q ? "No matches." : empty}</li>}
        {listed.map((x) => {
          const text = picked.get(x.id);
          const isOn = text !== undefined;
          const name = x.payee || "No name";
          return (
            <li key={x.id} data-id={x.id} className={`link-row ${isOn ? "is-on" : ""}`}>
              <Main className="link-main">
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
                    {isExactMatch(row, x) && (
                      <>
                        {" "}
                        <span className="badge badge-custom">Same amount</span>
                      </>
                    )}
                  </strong>
                  <small>{aboutLinked(x, accountName)}</small>
                </span>
                <span className="link-left">
                  {canEdit ? leftText(row, x) : <strong>{m(x.here)}</strong>}
                </span>
              </Main>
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
          <span style={{ width: `${share * 100}%` }} />
        </div>
        <dl>
          {parts.map(({ label, cents, tone }) => (
            <div key={label} className={tone && `is-${tone}`}>
              <dt>{label}</dt>
              <dd>{m(cents)}</dd>
            </div>
          ))}
        </dl>
      </div>
    </RecordDialog>
  );
}
