import {
  blankRoom,
  type RoomFields,
  readRoom,
  withPlan,
} from "@moneymap/client/contributions/form";
import type { Whose } from "@moneymap/client/contributions/rooms";
import type { Plan, RoomEntry } from "@moneymap/client/data/model";
import { cad, PLAN_KEYS, PLANS } from "@moneymap/client/data/plans";
import type { Room } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { type ReactNode, useState } from "react";
import { useHousehold } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

interface Props {
  // Null to let the person choose.
  whose: Whose | null;
  room: Room | undefined;
  onSave: (entry: Omit<RoomEntry, "id">) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
  // What was entered before.
  children?: ReactNode;
}

export function RoomForm({ whose, room, onSave, children, ...dialog }: Props) {
  const { people, me } = useHousehold();
  const members = people.filter((p) => !p.hasLeft);
  const today = todayISO();
  const [fields, setFields] = useState(() =>
    blankRoom(whose ?? { plan: "tfsa", userId: me.userId }, today),
  );
  const [isChecked, setIsChecked] = useState(false);
  const change = (patch: Partial<RoomFields>) => setFields((now) => ({ ...now, ...patch }));
  const { plan, userId, asOf } = fields;
  const read = readRoom(fields, today);
  const problems = isChecked && "problems" in read ? read.problems : null;

  function submit() {
    setIsChecked(true);
    if ("problems" in read) focusFirstError();
    else onSave(read.values);
  }

  const amountField = (label: string, key: "amount" | "lifetimeLeft", placeholder: string) => (
    <Field label={label} prefix="CAD" error={problems?.[key]}>
      {(field) => (
        <input
          {...field}
          {...(key === "amount" && { ref: focusOnMount })}
          className="input"
          inputMode="decimal"
          autoComplete="off"
          placeholder={placeholder}
          value={fields[key]}
          onChange={(e) => change({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  const name = people.find((p) => p.userId === userId)?.name ?? "Former member";
  const now = whose ? room?.now : null;
  return (
    <RecordDialog
      title={whose ? `${name}’s ${PLANS[plan].label} room` : "Set contribution room"}
      submitLabel="Save room"
      onSubmit={submit}
      {...dialog}
    >
      {now && (
        <div className="current-box">
          <div>
            <span className="muted">{now.left < 0 ? "Over today" : "Left today"}</span>
            <strong>{cad(Math.abs(now.left))}</strong>
          </div>
          <span className="muted">
            From {cad(now.start)} on {fmtDate(now.from)}
            {now.lifetimeLeft !== null && (
              <>
                <br />
                {cad(now.lifetimeLeft)} lifetime left
              </>
            )}
          </span>
        </div>
      )}
      <div className="form-grid">
        {!whose && (
          <>
            <Field label="Plan">
              {(field) => (
                <select
                  {...field}
                  className="select"
                  value={plan}
                  onChange={(e) => change(withPlan(e.target.value as Plan, today))}
                >
                  {PLAN_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {PLANS[key].label}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label="Person">
              {(field) => (
                <select
                  {...field}
                  className="select"
                  value={userId}
                  onChange={(e) => change({ userId: e.target.value })}
                >
                  {members.map((p) => (
                    <option key={p.userId} value={p.userId}>
                      {p.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </>
        )}
        {amountField("Room left", "amount", "0")}
        {plan === "fhsa" && amountField("Lifetime room left", "lifetimeLeft", "40000")}
        <Field label="As of" error={problems?.asOf}>
          {(field) => (
            <DateInput
              field={field}
              max={today}
              value={asOf}
              onChange={(asOf) => change({ asOf })}
            />
          )}
        </Field>
      </div>
      <p className="field-hint room-hint">{PLANS[plan].source}</p>
      {children}
    </RecordDialog>
  );
}
