import { useState } from "react";
import { Button, ButtonRow } from "./Button";
import { InputField } from "./Field";
import { Sheet, SheetBody } from "./Sheet";

// The longest that the cloud takes.
export const LONGEST_NAME = 80;

interface Props {
  title: string;
  label: string;
  hint?: string;
  name: string;
  onSave: (name: string) => void;
  onClose: () => void;
}

export function RenameSheet({ title, label, hint, name, onSave, onClose }: Props) {
  const [typed, setTyped] = useState(name);
  const [error, setError] = useState<string>();
  const submit = () => {
    const next = typed.trim();
    if (!next) {
      setError("Enter a name.");
      return;
    }
    onClose();
    if (next !== name) onSave(next);
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <SheetBody>
        <InputField
          label={label}
          hint={hint}
          autoFocus
          selectTextOnFocus
          maxLength={LONGEST_NAME}
          value={typed}
          error={error}
          onChange={(text) => {
            setTyped(text);
            setError(undefined);
          }}
          onSubmitEditing={submit}
        />
        <ButtonRow>
          <Button label="Save" onPress={submit} />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}
