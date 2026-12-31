import { Fragment } from "react";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

async function copy(command: string) {
  try {
    await navigator.clipboard.writeText(command);
    toast("Copied");
  } catch {
    toast("It couldn’t be copied. Select the command and copy it yourself.", "error");
  }
}

interface Props {
  /** The name of the system that it's for. */
  system: string;
  text: string;
}

/** On one line, which scrolls if it doesn't fit. */
export const Command = ({ system, text }: Props) => (
  <div className="command">
    <code>{text}</code>
    <button
      type="button"
      className="icon-btn"
      aria-label={`Copy the command for ${system}`}
      onClick={() => copy(text)}
    >
      <Icon name="copy" size={18} />
    </button>
  </div>
);

export const Terminal = ({ system, text }: Props) => (
  <div className="terminal">
    <div className="terminal-top">
      Terminal
      <button
        type="button"
        className="btn btn-gold"
        aria-label={`Copy the command for ${system}`}
        onClick={() => copy(text)}
      >
        <Icon name="copy" size={18} /> Copy
      </button>
    </div>
    <code>{breakable(text)}</code>
  </div>
);

/** Lets a long address go on in the next line after a slash, instead of in the middle of a word. */
const breakable = (command: string) =>
  command
    .replace(/([^/:]\/)/g, "$1\n")
    .split("\n")
    .map((part, index) => (
      <Fragment key={part}>
        {index > 0 && <wbr />}
        {part}
      </Fragment>
    ));
