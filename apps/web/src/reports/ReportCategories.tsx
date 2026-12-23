import { useState } from "react";
import type { CategoryBook } from "../categories/book";
import type { Category, Flow } from "../data/model";
import { Dialog } from "../ui/Dialog";

interface Props {
  book: CategoryBook;
  hidden: readonly string[];
  onSave: (hidden: string[]) => void;
  onClose: () => void;
}

const TYPES: { type: Flow; label: string }[] = [
  { type: "expense", label: "Expenses" },
  { type: "income", label: "Income" },
];

export function ReportCategories({ book, hidden, onSave, onClose }: Props) {
  const [off, setOff] = useState<ReadonlySet<string>>(new Set(hidden));
  const idsOf = (category: Category) => [category, ...book.subsOf(category)].map((x) => x.id);

  function setIsOn(ids: string[], isOn: boolean) {
    const next = new Set(off);
    for (const id of ids) {
      if (isOn) next.delete(id);
      else next.add(id);
    }
    setOff(next);
  }
  // A category that's left out leaves out all its subcategories, whether they're listed or not.
  function setIsSubOn(category: Category, id: string, isOn: boolean) {
    const subs = book.subsOf(category).map((x) => x.id);
    const on = subs.filter((x) => (x === id ? isOn : !off.has(category.id) && !off.has(x)));
    const next = new Set([...off].filter((x) => x !== category.id && !subs.includes(x)));
    const left = on.length ? subs.filter((x) => !on.includes(x)) : idsOf(category);
    setOff(new Set([...next, ...left]));
  }

  return (
    <Dialog
      title="Categories in this report"
      submitLabel="Show report"
      onSubmit={() => onSave([...off])}
      onClose={onClose}
    >
      <p className="confirm-text">
        Only you see this choice. The totals leave out what isn’t ticked.
      </p>
      {TYPES.map(({ type, label }) => {
        const list = book.categories.filter((x) => x.type === type);
        const ids = list.flatMap(idsOf);
        const isAllOn = !ids.some((id) => off.has(id));
        return (
          <fieldset key={type} className="plain-fieldset report-choices">
            <legend>
              {label}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setIsOn(ids, !isAllOn)}
              >
                {isAllOn ? "Leave out all" : "Tick all"}
              </button>
            </legend>
            {list.map((category) => (
              <div key={category.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!off.has(category.id)}
                    onChange={(e) => setIsOn(idsOf(category), e.target.checked)}
                  />
                  {category.name}
                </label>
                {book.subsOf(category).map((sub) => (
                  <label key={sub.id} className="check is-sub">
                    <input
                      type="checkbox"
                      checked={!off.has(category.id) && !off.has(sub.id)}
                      onChange={(e) => setIsSubOn(category, sub.id, e.target.checked)}
                    />
                    {sub.name}
                  </label>
                ))}
              </div>
            ))}
          </fieldset>
        );
      })}
    </Dialog>
  );
}
