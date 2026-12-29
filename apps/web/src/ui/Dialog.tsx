import { createContext, type ReactNode, type SubmitEvent, useId } from "react";
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { useHousehold, useHouseholdState } from "../app/household";
import { Icon } from "./Icon";

interface Props {
  title: string;
  description?: string;
  size?: "sm" | "md" | "lg";
  submitLabel?: ReactNode;
  cancelLabel?: string;
  isDanger?: boolean;
  // It can't be closed or submitted meanwhile.
  isBusy?: boolean;
  // Something it needs is still loading.
  isWaiting?: boolean;
  onSubmit?: () => void;
  onClose: () => void;
  // What gets focus once it's closed. Needed if a menu opened it, because the menu item that had
  // focus is gone by then.
  returnFocus?: () => HTMLElement | null;
  // For when that button does more than close it. It's then apart from the others.
  onCancel?: () => void;
  children: ReactNode;
}

// Popovers outside the fieldset don't inherit its disabled state.
export const RecordFieldsDisabled = createContext(false);

export function RecordDialog(props: Props) {
  const { client } = useHousehold();
  const live = useHouseholdState((s) => s.status === "live");
  const epoch = useHouseholdState((s) => s.epoch);
  return (
    <Dialog
      {...props}
      isWaiting={!live || !!props.isWaiting}
      onSubmit={() => {
        if (client.store.getState().status === "live" && client.epoch === epoch) props.onSubmit?.();
      }}
    >
      {!live && (
        <p className="callout callout-neutral" role="status">
          Reconnecting… You can save when your home server is back.
        </p>
      )}
      <fieldset disabled={!live} className="record-fields">
        <RecordFieldsDisabled value={!live}>{props.children}</RecordFieldsDisabled>
      </fieldset>
    </Dialog>
  );
}

export function Dialog({
  title,
  description,
  size = "md",
  submitLabel,
  cancelLabel = submitLabel ? "Cancel" : "Close",
  isDanger = false,
  isBusy = false,
  isWaiting = false,
  onSubmit,
  onClose,
  returnFocus,
  onCancel,
  children,
}: Props) {
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    // Another form may have opened this one, and React passes the event on to it.
    e.stopPropagation();
    if (!isBusy && !isWaiting) onSubmit?.();
  };
  return (
    <ModalOverlay
      className="modal-backdrop"
      isOpen
      isDismissable={!isBusy}
      isKeyboardDismissDisabled={isBusy}
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      {...(returnFocus && { restoreFocus: returnFocus })}
    >
      <Modal className={`modal modal-${size}`}>
        <AriaDialog>
          <form className="modal-form" noValidate onSubmit={submit}>
            <header className="modal-header">
              <div>
                <Heading slot="title" level={2}>
                  {title}
                </Heading>
                {description && <p className="modal-desc">{description}</p>}
              </div>
              <button
                type="button"
                className="icon-btn"
                aria-label="Close"
                disabled={isBusy}
                onClick={onClose}
              >
                <Icon name="x" />
              </button>
            </header>
            <div className="modal-body">{children}</div>
            <footer className="modal-footer">
              <button
                type="button"
                className={`btn btn-secondary ${onCancel ? "is-apart" : ""}`}
                disabled={isBusy}
                onClick={onCancel ?? onClose}
              >
                {cancelLabel}
              </button>
              {submitLabel && (
                <button
                  type="submit"
                  className={`btn ${isDanger ? "btn-danger" : "btn-primary"}`}
                  disabled={isBusy || isWaiting}
                >
                  {submitLabel}
                </button>
              )}
            </footer>
          </form>
        </AriaDialog>
      </Modal>
    </ModalOverlay>
  );
}

// Waits for the errors to be drawn.
export const focusFirstError = () =>
  setTimeout(() => document.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());

// For the input that a field is around.
export interface ControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

interface FieldProps {
  label: string;
  isOptional?: boolean;
  isWide?: boolean;
  hint?: ReactNode;
  error?: string | undefined;
  // For an error that comes while focus stays in the field, which screen readers wouldn't say otherwise.
  isAnnounced?: boolean;
  prefix?: ReactNode;
  suffix?: string;
  children: (props: ControlProps) => ReactNode;
}

export function Field(props: FieldProps) {
  const { label, isOptional, isWide, hint, error, isAnnounced, prefix, suffix, children } = props;
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = children({
    id,
    ...(error && { "aria-invalid": true }),
    ...(describedBy && { "aria-describedby": describedBy }),
  });
  return (
    <div className={`field ${isWide ? "span-2" : ""} ${error ? "has-error" : ""}`}>
      <label htmlFor={id}>
        <span>{label}</span>
        {isOptional && <span className="optional">Optional</span>}
      </label>
      {prefix || suffix ? (
        <div className="input-group">
          {typeof prefix === "string" ? <span className="input-addon">{prefix}</span> : prefix}
          {control}
          {suffix && <span className="input-addon">{suffix}</span>}
        </div>
      ) : (
        control
      )}
      {error ? (
        <div className="field-error" id={`${id}-error`} {...(isAnnounced && { role: "alert" })}>
          {error}
        </div>
      ) : (
        hint && (
          <div className="field-hint" id={`${id}-hint`}>
            {hint}
          </div>
        )
      )}
    </div>
  );
}
