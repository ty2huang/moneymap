import type { SetupStep } from "@moneymap/client/data/model";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import { Icon } from "../ui/Icon";
import { type Phase, useFold } from "./gettingStartedFold";
import { isDone, type Progress, STEPS, setupProgress } from "./setup";

export function GettingStarted() {
  const { client, me, people, name } = useHousehold();
  const live = useHouseholdState((s) => s.status === "live");
  const role = useHouseholdState((s) => s.role);
  const records = useHouseholdState((s) => s.records);
  const id = useId();
  const progress = setupProgress(records, { ...me, role }, people, name !== undefined);
  const done = progress.filter(isDone).length;
  const isFinished = done === progress.length;
  const current: Phase = isFinished ? "finished" : "unfinished";
  // As it was when they last folded it or opened the page, so that it doesn't fold right when they mark the last step.
  const [phase, setPhase] = useState(current);
  const [isOpen, setIsOpen] = useFold(phase);
  const next = progress.find((p) => !isDone(p));
  if (!live || role === "viewer") return null;

  function toggle() {
    setPhase(current);
    setIsOpen(current, !isOpen);
  }

  function mark(step: SetupStep, isMarked: boolean) {
    const marked = records.memberSettings.get(me.userId)?.setupStepsDone ?? [];
    const others = marked.filter((other) => other !== step);
    const setupStepsDone = isMarked ? [...others, step] : others;
    void saveEdits(client, [
      { op: "update", kind: "memberSettings", id: me.userId, patch: { setupStepsDone } },
    ]);
  }

  return (
    <section className={`card gs ${isOpen ? "is-open" : ""}`} aria-labelledby={id}>
      <header className="gs-head">
        <Icon name={isOpen ? "chevronDown" : "chevronRight"} size={16} />
        <div className="gs-title">
          <h2 id={id}>
            <button type="button" aria-expanded={isOpen} onClick={toggle}>
              Getting started
            </button>
          </h2>
          <p>
            {isFinished
              ? "All set. Open it again any time."
              : "A few steps to set up MoneyMap for your household."}
          </p>
        </div>
        {isFinished ? (
          <span className="gs-all">
            <Icon name="check" size={14} /> All {done} done
          </span>
        ) : (
          <div className="gs-progress">
            <span>
              {done} of {progress.length} done
            </span>
            <progress aria-hidden="true" value={done} max={progress.length} />
          </div>
        )}
      </header>
      {isOpen && (
        <ol className="gs-steps">
          {progress.map((p) => (
            <Step key={p.step} progress={p} isNext={p === next} onMark={mark} />
          ))}
        </ol>
      )}
    </section>
  );
}

interface StepProps {
  progress: Progress;
  isNext: boolean;
  onMark: (step: SetupStep, isMarked: boolean) => void;
}

function Step({ progress, isNext, onMark }: StepProps) {
  const { step, found } = progress;
  const { title, text, icon, to, page } = STEPS[step];
  const done = isDone(progress);
  return (
    <li className={`gs-step ${done ? "is-done" : ""} ${isNext ? "is-next" : ""}`}>
      <span className="gs-mark">
        <Icon name={done ? "check" : icon} size={done ? 14 : 15} />
      </span>
      <div className="gs-about">
        <h3>{title}</h3>
        {found !== null ? (
          <p className="gs-done">Done · {found}</p>
        ) : done ? (
          <p className="gs-done">
            You marked this done ·{" "}
            <button
              type="button"
              className="link"
              aria-label={`Undo marking “${title}” as done`}
              onClick={(e) => {
                keepFocus(e.currentTarget);
                onMark(step, false);
              }}
            >
              Undo
            </button>
          </p>
        ) : (
          <p>{text}</p>
        )}
      </div>
      <div className="gs-actions">
        {!done && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label={`Mark “${title}” as done`}
            onClick={(e) => {
              keepFocus(e.currentTarget);
              onMark(step, true);
            }}
          >
            Mark as done
          </button>
        )}
        <Link to={to} className={`btn btn-sm ${isNext ? "btn-primary" : "btn-secondary"}`}>
          {done ? "Open" : "Go to"} {page}
          <Icon name="chevronRight" size={14} />
        </Link>
      </div>
    </li>
  );
}

// The button goes away, but its step's link stays.
const keepFocus = (button: HTMLElement) =>
  button.closest("li")?.querySelector<HTMLElement>("a")?.focus();
