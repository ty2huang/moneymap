/* A form, or a question, over the page. */
import { type ReactNode, type SubmitEvent, useId } from "react";
import { Dialog as AriaDialog, Heading, Modal, ModalOverlay } from "react-aria-components";
import { Icon } from "./Icon";

interface Props {
  title: string;
  size?: "sm" | "md" | "lg";
  /** Without it, there's only a Close button. */
  submitLabel?: string | undefined;
  isDanger?: boolean;
  onSubmit?: () => void;
  onClose: () => void;
  children: ReactNode;
}

export function Dialog({
  title,
  size = "md",
  submitLabel,
  isDanger = false,
  onSubmit,
  onClose,
  children,
}: Props) {
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    e.stopPropagation(); /* it may have been opened from another form */
    onSubmit?.();
  };
  return (
    <ModalOverlay
      className="modal-backdrop is-open"
      isOpen
      isDismissable
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
    >
      <Modal className={`modal modal-${size}`}>
        <AriaDialog>
          <form className="modal-form" noValidate onSubmit={submit}>
            <header className="modal-header">
              <Heading slot="title" level={2}>
                {title}
              </Heading>
              <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
                <Icon name="x" />
              </button>
            </header>
            <div className="modal-body">{children}</div>
            <footer className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                {submitLabel ? "Cancel" : "Close"}
              </button>
              {submitLabel && (
                <button type="submit" className={`btn ${isDanger ? "btn-danger" : "btn-primary"}`}>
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

interface FieldProps {
  label: string;
  isOptional?: boolean;
  hint?: string;
  error?: string | undefined;
  /** Shown in front of the control, such as "$". */
  prefix?: string;
  children: (props: {
    id: string;
    "aria-invalid"?: true;
    "aria-describedby"?: string;
  }) => ReactNode;
}

export function Field({ label, isOptional, hint, error, prefix, children }: FieldProps) {
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = children({
    id,
    ...(error && { "aria-invalid": true }),
    ...(describedBy && { "aria-describedby": describedBy }),
  });
  return (
    <div className={`field ${error ? "has-error" : ""}`}>
      <label htmlFor={id}>
        <span>{label}</span>
        {isOptional && <span className="optional">Optional</span>}
      </label>
      {prefix ? (
        <div className="input-group">
          <span className="input-addon">{prefix}</span>
          {control}
        </div>
      ) : (
        control
      )}
      {error ? (
        <div className="field-error" id={`${id}-error`}>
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
