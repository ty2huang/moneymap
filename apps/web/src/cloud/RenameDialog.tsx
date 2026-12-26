import { MAX_NAME } from "@moneymap/client/cloud/calls";
import { useState } from "react";
import { Dialog, Field } from "../ui/Dialog";

interface Props {
  title: string;
  label: string;
  hint?: string;
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

export function RenameDialog(props: Props) {
  const { title, label, hint, name, onSave, onClose, returnFocus } = props;
  const [typed, setTyped] = useState(name);
  const [isMissing, setIsMissing] = useState(false);
  return (
    <Dialog
      title={title}
      size="sm"
      submitLabel="Save"
      onSubmit={() => {
        const next = typed.trim();
        if (!next) {
          setIsMissing(true);
          return;
        }
        onClose();
        if (next !== name) onSave(next);
      }}
      onClose={onClose}
      {...(returnFocus && { returnFocus })}
    >
      <Field
        label={label}
        {...(hint && { hint })}
        error={isMissing ? "Give it a name." : undefined}
      >
        {(field) => (
          <input
            {...field}
            className="input"
            maxLength={MAX_NAME}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setIsMissing(false);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}
