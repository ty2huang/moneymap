import { Icon } from "@moneymap/web/ui/Icon";
import type { ReactNode } from "react";
import { takeFocus } from "./Screen";

interface Props {
  mood?: "good" | "bad" | "busy" | "stopped";
  title: string;
  isAlert?: boolean;
  // It took the place of what had the focus.
  isFocused?: boolean;
  children?: ReactNode;
}

export const Hero = ({ mood, title, isAlert, isFocused, children }: Props) => (
  <header className="hero">
    <div className={`emblem ${mood ? `is-${mood}` : ""}`}>
      <Icon name="home" size={38} />
      {mood && mood !== "busy" && (
        <span className="mark">
          {mood !== "stopped" && (
            <Icon name={mood === "good" ? "check" : "x"} size={15} strokeWidth={3} />
          )}
        </span>
      )}
    </div>
    <div role={mood === "busy" ? "status" : undefined}>
      <h1 tabIndex={isFocused ? -1 : undefined} ref={isFocused ? takeFocus : undefined}>
        {title}
      </h1>
      {children && <p role={isAlert ? "alert" : undefined}>{children}</p>}
    </div>
  </header>
);
