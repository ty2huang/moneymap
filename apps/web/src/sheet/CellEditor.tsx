import { createPortal } from "react-dom";
import { CellCalendar } from "../ui/Calendar";
import { Icon } from "../ui/Icon";
import { activeOption, type Draft, draftDate, listedOptions, queryOf } from "./draft";
import type { GridController } from "./GridController";
import type { Column, Option, SheetRow } from "./types";

interface Props<R extends SheetRow, P extends object> {
  controller: GridController<R, P>;
  row: R;
  column: Column<R, P>;
  draft: Draft<P>;
}

const POPUP_ID = "sheet-pop";
const optionId = (i: number) => `sheet-option-${i}`;

const focusAtEnd = (input: HTMLInputElement | null) => input?.focus({ preventScroll: true });
function focusAndSelect(input: HTMLInputElement | null) {
  focusAtEnd(input);
  input?.select();
}
const scrollIntoList = (option: HTMLElement | null) => option?.scrollIntoView({ block: "nearest" });

export function CellEditor<R extends SheetRow, P extends object>(props: Props<R, P>) {
  const { controller, row, column, draft } = props;
  const { text, error, calendar } = draft;
  const listed = listedOptions(column, draft);
  const at = activeOption(column, draft, listed);
  const isList = Boolean(column.options);
  const hasOptions = isList && !error && listed.length > 0;
  const isSearching = queryOf(draft) !== "";
  const note = error ?? (isSearching ? "No match" : (column.none ?? "Nothing to choose from"));
  return (
    <div
      className={`cell-editor ${column.isNumeric ? "num" : ""}`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <input
        ref={draft.isTypedOver ? focusAtEnd : focusAndSelect}
        type="text"
        className={`cell-input ${error ? "is-invalid" : ""}`}
        autoComplete="off"
        spellCheck={false}
        aria-label={column.label}
        aria-invalid={Boolean(error)}
        {...(isList && {
          role: "combobox",
          "aria-autocomplete": "list" as const,
          "aria-expanded": hasOptions,
          "aria-controls": POPUP_ID,
          "aria-activedescendant": hasOptions && at >= 0 ? optionId(at) : undefined,
        })}
        value={text}
        onChange={(e) => controller.onEditorType(e.target.value)}
        onKeyDown={controller.onEditorKeyDown}
        onPointerDown={controller.closeCalendar}
        onBlur={controller.onEditorBlur}
      />
      {column.isDate && (
        <>
          <button
            type="button"
            className="cell-cal"
            tabIndex={-1}
            aria-label="Open calendar"
            aria-expanded={calendar !== null}
            onMouseDown={(e) => e.preventDefault()}
            onClick={controller.onCalendarButton}
          >
            <Icon name="calendar" size={15} />
          </button>
          <input
            type="date"
            className="cell-date"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(e) => e.target.value && controller.onChooseDate(e.target.value)}
          />
        </>
      )}
      {calendar && (
        <CellCalendar
          value={draftDate(column, row, draft)}
          state={calendar}
          onStep={controller.onCalendarStep}
        />
      )}
      {(error || hasOptions || (isList && !column.isFree)) &&
        createPortal(
          <div id={POPUP_ID} className="sheet-pop">
            {hasOptions ? (
              <Options
                label={column.label}
                options={listed}
                at={at}
                isSearching={isSearching}
                onChoose={controller.onChoose}
              />
            ) : (
              <p
                className={`sheet-pop-note ${error ? "is-error" : ""}`}
                role={error ? "alert" : undefined}
              >
                {note}
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

interface OptionsProps<P> {
  label: string;
  options: Option<P>[];
  at: number;
  isSearching: boolean;
  onChoose: (option: Option<P>) => void;
}
function Options<P>({ label, options, at, isSearching, onChoose }: OptionsProps<P>) {
  const itemOf = (option: Option<P>, i: number) => (
    <button
      key={optionId(i)}
      ref={i === at ? scrollIntoList : undefined}
      type="button"
      className={`sheet-option ${i === at ? "is-on" : ""}`}
      role="option"
      id={optionId(i)}
      aria-selected={i === at}
      tabIndex={-1}
      onClick={() => onChoose(option)}
    >
      {option.icon && <Icon name={option.icon} size={15} />}
      <span>{option.label}</span>
      {option.meta && (isSearching || option.meta !== option.group) && <small>{option.meta}</small>}
    </button>
  );
  return (
    <div role="listbox" aria-label={label} tabIndex={-1}>
      {options.flatMap((option, i) => {
        const isNewGroup = option.group && option.group !== options[i - 1]?.group;
        if (isSearching || !isNewGroup) return [itemOf(option, i)];
        return [
          <div key={option.group} className="sheet-group" role="presentation">
            {option.group}
          </div>,
          itemOf(option, i),
        ];
      })}
    </div>
  );
}
