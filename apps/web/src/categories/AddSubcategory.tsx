import type { CategoryBook } from "@moneymap/client/categories/book";
import { MAX_NAME, nameProblem } from "@moneymap/client/categories/names";
import type { Category } from "@moneymap/client/data/model";
import { useId, useState } from "react";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";

interface Props {
  category: Category;
  book: CategoryBook;
  label: string;
  isOpen: boolean;
  canEdit: boolean;
  onOpenChange: (isOpen: boolean) => void;
  onAdd: (name: string) => void;
}

export function AddSubcategory({
  category,
  book,
  label,
  isOpen,
  canEdit,
  onOpenChange,
  onAdd,
}: Props) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [wasClosed, setWasClosed] = useState(false);
  const errorId = useId();

  if (!isOpen) {
    return (
      <li>
        <button
          type="button"
          className="chip chip-add"
          aria-label={`Add a subcategory to ${category.name}`}
          // Closing the field with the keyboard comes back here.
          ref={wasClosed ? focusOnMount : undefined}
          onBlur={() => setWasClosed(false)}
          onClick={() => onOpenChange(true)}
        >
          <Icon name="plus" size={13} /> {label}
        </button>
      </li>
    );
  }

  const close = () => {
    setName("");
    setError(undefined);
    setWasClosed(true);
    onOpenChange(false);
  };
  return (
    <li className="add-sub">
      <form
        className={`field ${error ? "has-error" : ""}`}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!canEdit) return;
          const problem = nameProblem(book, { name, type: category.type, parentId: category.id });
          setError(problem);
          if (problem) return;
          onAdd(name.trim());
          setName("");
        }}
      >
        <div className="add-sub-row">
          <input
            ref={focusOnMount}
            className="input"
            placeholder="New subcategory"
            aria-label={`New subcategory in ${category.name}`}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            autoComplete="off"
            maxLength={MAX_NAME}
            disabled={!canEdit}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
            }}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={!canEdit}>
            Add
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={close}>
            Done
          </button>
        </div>
        {error && (
          <div className="field-error" id={errorId}>
            {error}
          </div>
        )}
      </form>
    </li>
  );
}
