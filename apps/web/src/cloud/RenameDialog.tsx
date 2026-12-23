import { useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { MAX_NAME } from "./api";

interface Props {
  title: string;
  label: string;
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function RenameDialog({ title, label, name, onSave, onClose, returnFocus }: Props) {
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
      returnFocus={returnFocus}
    >
      <Field label={label} error={isMissing ? "Give it a name." : undefined}>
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
