import { useState } from "react";
import { useHousehold } from "../app/household";
import type { Plan, RoomEntry } from "../data/model";
import { FHSA_LIFETIME, FHSA_YEARLY, PLAN_KEYS, PLANS } from "../data/plans";
import { dateOn, dateParts, todayISO } from "../lib/dates";
import { centsText, parseMoney } from "../lib/money";
import { Dialog, Field, focusFirstError } from "../ui/Dialog";

interface Props {
  // Null to let the person choose.
  whose: { plan: Plan; userId: string } | null;
  onSave: (entry: Omit<RoomEntry, "id">) => void;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function RoomForm({ whose, onSave, ...dialog }: Props) {
  const { people, me } = useHousehold();
  const members = people.filter((p) => !p.hasLeft);
  const today = todayISO();
  const [fields, setFields] = useState({
    plan: whose?.plan ?? ("tfsa" as Plan),
    userId: whose?.userId ?? me.userId,
    asOf: dateOn(dateParts(today)[0], 1, 1),
    amount: "",
    lifetimeLeft: "",
  });
  const [isChecked, setIsChecked] = useState(false);
  const change = (patch: Partial<typeof fields>) => setFields((now) => ({ ...now, ...patch }));
  const { plan, userId, asOf } = fields;
  const amount = parseMoney(fields.amount)?.cents;
  const lifetimeLeft = plan === "fhsa" ? parseMoney(fields.lifetimeLeft)?.cents : null;

  const errors = {
    asOf: !asOf || asOf > today ? "Choose today or an earlier day." : undefined,
    amount: amount === undefined ? "Enter the room, or 0 if there’s none." : undefined,
    lifetimeLeft:
      lifetimeLeft === undefined || (lifetimeLeft ?? 0) < 0 || (lifetimeLeft ?? 0) > FHSA_LIFETIME
        ? "Enter an amount from $0 to $40,000."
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

  const amountField = (
    label: string,
    key: "amount" | "lifetimeLeft",
    placeholder: number,
    hint?: string,
  ) => (
    <Field label={label} prefix="$" error={error(key)} {...(hint && { hint })}>
      {(field) => (
        <input
          {...field}
          className="input"
          inputMode="decimal"
          autoComplete="off"
          placeholder={centsText(placeholder)}
          value={fields[key]}
          onChange={(e) => change({ [key]: e.target.value })}
        />
      )}
    </Field>
  );

  return (
    <Dialog
      title={whose ? `Enter ${PLANS[plan].label} room` : "Enter contribution room"}
      size="sm"
      submitLabel="Save"
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-stack">
        {!whose && (
          <Field label="Plan">
            {(field) => (
              <select
                {...field}
                className="select"
                value={plan}
                onChange={(e) => change({ plan: e.target.value as Plan })}
              >
                {PLAN_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {PLANS[key].label}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {!whose && members.length > 1 && (
          <Field label="Whose">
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
        )}
        <Field
          label="At the start of"
          error={error("asOf")}
          hint="Contributions from this day on are taken off."
        >
          {(field) => (
            <input
              {...field}
              className="input"
              type="date"
              max={today}
              value={asOf}
              onChange={(e) => change({ asOf: e.target.value })}
            />
          )}
        </Field>
        {amountField(
          "Room that day",
          "amount",
          plan === "fhsa" ? FHSA_YEARLY : 0,
          PLANS[plan].source,
        )}
        {plan === "fhsa" &&
          amountField(
            "Lifetime room left that day",
            "lifetimeLeft",
            FHSA_LIFETIME,
            "$40,000 minus everything contributed before then.",
          )}
      </div>
    </Dialog>
  );
}
