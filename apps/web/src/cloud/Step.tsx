import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";

interface Props {
  title: string;
  text?: ReactNode;
  icon?: IconName;
  onBack?: (() => void) | undefined;
  // Which one it is of the steps that belong together.
  place?: { step: number; of: number };
  // While the title is about something that's still going on.
  isWorking?: boolean;
  // For a step that opened in place of another, so that the keyboard and screen readers go on from it.
  isFocused?: boolean;
  children?: ReactNode;
}

// A page with one thing to do, before someone is in a household.
export const Step = (props: Props) => {
  const {
    title,
    text,
    icon,
    onBack,
    place,
    isWorking = false,
    isFocused = false,
    children,
  } = props;
  return (
    <section className="step">
      {onBack && (
        <div className="step-top">
          <button type="button" className="icon-btn" aria-label="Back" onClick={onBack}>
            <Icon name="arrowLeft" size={20} />
          </button>
          {place && <Place {...place} />}
        </div>
      )}
      {icon && (
        <div className="step-icon">
          <Icon name={icon} size={30} />
        </div>
      )}
      <header>
        <h1 tabIndex={-1} ref={isFocused ? focusOnMount : null}>
          {isWorking ? <span role="status">{title}</span> : title}
        </h1>
        {text && <p>{text}</p>}
      </header>
      {children}
    </section>
  );
};

const Place = ({ step, of }: { step: number; of: number }) => (
  <div className="step-place" role="img" aria-label={`Step ${step} of ${of}`}>
    {Array.from({ length: of }, (_, i) => (
      <span key={i} className={i < step ? "is-reached" : ""} />
    ))}
  </div>
);
