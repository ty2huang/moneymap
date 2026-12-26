import { type MouseEvent, type Ref, type SyntheticEvent, useState } from "react";
import { flushSync } from "react-dom";
import type { ControlProps } from "../ui/Dialog";
import { editCode } from "./typedCode";

interface Props extends ControlProps {
  length: number;
  // Whether it only has digits, which phones have a keyboard for.
  isNumeric?: boolean;
  value: string;
  isFound: boolean;
  isWrong: boolean;
  isReadOnly: boolean;
  inputRef?: Ref<HTMLInputElement>;
  onType: (code: string) => void;
}

// One box for each character. A single invisible input lies on top of them, so that typing, pasting and screen
// readers work as in any other input.
export function CodeInput(props: Props) {
  const { length, isNumeric = false, value, isFound, isWrong, isReadOnly } = props;
  const { inputRef, onType } = props;
  const { id, "aria-invalid": isInvalid, "aria-describedby": describedBy } = props;
  const [[start, end], setSelection] = useState([0, 0]);
  const keepSelection = ({ currentTarget }: SyntheticEvent<HTMLInputElement>) =>
    setSelection([currentTarget.selectionStart ?? 0, currentTarget.selectionEnd ?? 0]);
  const isActive = (i: number) =>
    start === end ? i === Math.min(start, length - 1) : i >= start && i < end;

  // The input's own text isn't where the boxes are.
  function selectBox(e: MouseEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    if (e.detail > 1) {
      input.select();
      return keepSelection(e);
    }
    const { left, width } = input.getBoundingClientRect();
    const box = Math.min(Math.floor(((e.clientX - left) / width) * length), value.length);
    input.setSelectionRange(box, box + 1);
    keepSelection(e);
  }

  return (
    <div className={`code-input ${isFound ? "is-found" : ""}`}>
      {Array.from({ length }, (_, i) => (
        <span key={i} className={isActive(i) ? "is-active" : ""} aria-hidden="true">
          {value[i]}
        </span>
      ))}
      <input
        ref={inputRef}
        id={id}
        aria-invalid={isInvalid}
        aria-describedby={describedBy}
        inputMode={isNumeric ? "numeric" : "text"}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        readOnly={isReadOnly}
        value={value}
        onChange={(e) => {
          const input = e.currentTarget;
          const caretNow = input.selectionStart ?? input.value.length;
          const { code, caret } = editCode({
            before: value,
            from: start,
            text: input.value,
            caret: caretNow,
            length,
            isWrong,
            isNumeric,
          });
          // Set before the caret, because giving the input another text moves it to the end. For a code that hasn't
          // changed, React would only do so after this handler.
          flushSync(() => onType(code));
          input.value = code;
          input.setSelectionRange(caret, caret);
          setSelection([caret, caret]);
        }}
        onClick={selectBox}
        onSelect={keepSelection}
      />
    </div>
  );
}
