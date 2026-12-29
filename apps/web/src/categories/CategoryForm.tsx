import type { CategoryBook } from "@moneymap/client/categories/book";
import type { CategoryValues } from "@moneymap/client/categories/edits";
import { CATEGORY_ICONS } from "@moneymap/client/categories/icons";
import { MAX_NAME, nameProblem } from "@moneymap/client/categories/names";
import type { Category, Flow } from "@moneymap/client/data/model";
import { useState } from "react";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";

interface Props {
  // A category or subcategory to edit. Null to add a category.
  item: Category | null;
  book: CategoryBook;
  onSave: (values: CategoryValues) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function CategoryForm({ item, book, onSave, ...dialog }: Props) {
  const [name, setName] = useState(item?.name ?? "");
  const [type, setType] = useState<Flow>(item?.type ?? "expense");
  const [icon, setIcon] = useState(item?.icon ?? "tag");
  const [error, setError] = useState<string>();
  const isSub = Boolean(item?.parentId);

  function submit() {
    const problem = nameProblem(book, {
      name,
      type,
      parentId: item?.parentId ?? null,
      ...(item && { id: item.id }),
    });
    setError(problem);
    if (problem) focusFirstError();
    else onSave({ name: name.trim(), type, icon });
  }

  return (
    <RecordDialog
      title={isSub ? "Rename subcategory" : item ? "Edit category" : "Add category"}
      size="sm"
      submitLabel={item ? "Save" : "Add category"}
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        <Field label="Name" error={error}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              placeholder="e.g. Wedding"
              autoComplete="off"
              maxLength={MAX_NAME}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          )}
        </Field>
        {!item && (
          <Field label="Used for">
            {(field) => (
              <select
                {...field}
                className="select"
                value={type}
                onChange={(e) => setType(e.target.value as Flow)}
              >
                <option value="expense">Expenses</option>
                <option value="income">Income</option>
              </select>
            )}
          </Field>
        )}
        {!isSub && (
          <fieldset className="field icon-picker">
            <legend>Icon</legend>
            <div className="icon-grid">
              {CATEGORY_ICONS.map(([value, label]) => (
                <label key={value} title={label}>
                  <input
                    type="radio"
                    name="icon"
                    aria-label={label}
                    checked={icon === value}
                    onChange={() => setIcon(value)}
                  />
                  <span>
                    <Icon name={value} />
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>
    </RecordDialog>
  );
}
