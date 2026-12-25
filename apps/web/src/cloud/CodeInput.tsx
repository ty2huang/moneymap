import { type SyntheticEvent, useState } from "react";
import type { ControlProps } from "../ui/Dialog";

interface Props extends ControlProps {
  length: number;
  value: string;
  isFound: boolean;
  onType: (typed: string) => void;
}

// One box for each character. A single invisible input lies on top of them, so that pasting, selecting and screen
// readers work as in any other input.
export function CodeInput({ length, value, isFound, onType, ...field }: Props) {
  const [[start, end], setSelection] = useState([0, 0]);
  const keepSelection = ({ currentTarget }: SyntheticEvent<HTMLInputElement>) =>
    setSelection([currentTarget.selectionStart ?? 0, currentTarget.selectionEnd ?? 0]);
  const isActive = (i: number) =>
    start === end ? i === Math.min(start, length - 1) : i >= start && i < end;
  return (
    <div className={`code-input ${isFound ? "is-found" : ""}`}>
      {Array.from({ length }, (_, i) => (
        <span key={i} className={isActive(i) ? "is-active" : ""} aria-hidden="true">
          {value[i]}
        </span>
      ))}
      <input
        {...field}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        value={value}
        onChange={(e) => {
          onType(e.target.value);
          keepSelection(e);
        }}
        onSelect={keepSelection}
      />
    </div>
  );
}
