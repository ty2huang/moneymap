import type { Plan, RoomEntry } from "@moneymap/client/data/model";
import { cad, FHSA_LIFETIME, PLAN_KEYS, PLANS, roomDay } from "@moneymap/client/data/plans";
import type { Room } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { parseMoney } from "@moneymap/client/lib/money";
import { type ReactNode, useState } from "react";
import { useHousehold } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

interface Props {
  // Null to let the person choose.
  whose: { plan: Plan; userId: string } | null;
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
  const [fields, setFields] = useState({
    plan: whose?.plan ?? ("tfsa" as Plan),
    userId: whose?.userId ?? me.userId,
    asOf: roomDay(whose?.plan ?? "tfsa", today),
    amount: "",
    lifetimeLeft: "",
  });
  const [isChecked, setIsChecked] = useState(false);
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));
  const { plan, userId, asOf } = fields;
  const amount = parseMoney(fields.amount)?.cents;
  const lifetimeLeft = plan === "fhsa" ? parseMoney(fields.lifetimeLeft)?.cents : null;

  const errors = {
    asOf: !asOf || asOf > today ? "Pick a date that isn’t in the future." : undefined,
    amount: amount === undefined ? "Enter the room left, such as 7000." : undefined,
    lifetimeLeft:
      lifetimeLeft === undefined || (lifetimeLeft ?? 0) < 0 || (lifetimeLeft ?? 0) > FHSA_LIFETIME
        ? "Enter what’s left of the $40,000."
        : undefined,
  };
  const error = (key: keyof typeof errors) => (isChecked ? errors[key] : undefined);

  function submit() {
    setIsChecked(true);
    if (Object.values(errors).some(Boolean) || amount === undefined || lifetimeLeft === undefined) {
      focusFirstError();
      return;
    }
    onSave({ plan, userId, asOf, amount, lifetimeLeft });
  }

  const amountField = (label: string, key: "amount" | "lifetimeLeft", placeholder: string) => (
    <Field label={label} prefix="CAD" error={error(key)}>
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
    <Dialog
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
                  onChange={(e) => {
                    const next = e.target.value as Plan;
                    change({ plan: next, asOf: roomDay(next, today) });
                  }}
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
        <Field label="As of" error={error("asOf")}>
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
    </Dialog>
  );
}
