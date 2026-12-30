import {
  type AccountFields,
  type AccountProblems,
  fieldsOf,
  ownerHint,
  readAccount,
  withOnlyOwner,
} from "@moneymap/client/accounts/accountFields";
import { ACCOUNT_GROUPS, ACCOUNT_TYPES, groupOf, isOwed } from "@moneymap/client/data/accounts";
import type { Account, AccountType } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import type { Currency } from "@moneymap/client/lib/money";
import { currencySymbol } from "@moneymap/client/lib/money";
import { useId, useState } from "react";
import { useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { DateInput } from "../ui/DateInput";
import { Field, focusFirstError, RecordDialog } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

const INSTITUTIONS = [
  "American Express",
  "BMO",
  "CIBC",
  "Desjardins",
  "EQ Bank",
  "National Bank",
  "PC Financial",
  "Questrade",
  "RBC",
  "Scotiabank",
  "Simplii Financial",
  "Tangerine",
  "TD",
  "Toyota Financial Services",
  "Wealthsimple",
];
const TYPES = Object.entries(ACCOUNT_TYPES) as [AccountType, { label: string; group: string }][];

interface Props {
  // Null to add one.
  account: Account | null;
  onSave: (values: Omit<Account, "id" | "disabledOn">) => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
}

export function AccountForm({ account, onSave, ...dialog }: Props) {
  const { people } = useHousehold();
  const home = useHomeCurrency();
  const accounts = useHouseholdState((s) => s.records.account);
  const trades = useHouseholdState((s) => s.records.trade);
  const assets = useHouseholdState((s) => s.records.asset);
  const today = todayISO();
  const [chosen, setChosen] = useState(() => fieldsOf(account, home, today));
  const fields = withOnlyOwner(chosen, account, people);
  const [problems, setProblems] = useState<AccountProblems>({});
  const institutions = useId();
  const change = (patch: Partial<AccountFields>) => setChosen((now) => ({ ...now, ...patch }));

  const group = groupOf(fields);
  const owed = isOwed(group);
  const owners = people.filter((p) => !p.hasLeft || p.userId === account?.ownerId);
  const needsOwner = ownerHint(fields);
  const isFormerOwner = fields.ownerId && !owners.some((p) => p.userId === fields.ownerId);

  function submit() {
    const read = readAccount(fields, today, account, {
      accounts: accounts.values(),
      hasTrades: account !== null && [...trades.values()].some((t) => t.accountId === account.id),
      hasAsset: account !== null && [...assets.values()].some((a) => a.loanId === account.id),
    });
    if ("problems" in read) {
      setProblems(read.problems);
      focusFirstError();
    } else onSave(read.values);
  }

  return (
    <RecordDialog
      title={account ? "Edit account" : "Add an account"}
      size="lg"
      submitLabel={account ? "Save changes" : "Add account"}
      onSubmit={submit}
      {...dialog}
    >
      <div className="form-grid">
        <Field label="Account name" isWide error={problems.name}>
          {(field) => (
            <input
              {...field}
              ref={focusOnMount}
              className="input"
              placeholder="e.g. Everyday Chequing"
              autoComplete="off"
              maxLength={200}
              value={fields.name}
              onChange={(e) => change({ name: e.target.value })}
            />
          )}
        </Field>
        <Field label="Type" error={problems.type}>
          {(field) => (
            <select
              {...field}
              className="select"
              value={fields.type}
              onChange={(e) => change({ type: e.target.value as AccountType })}
            >
              {ACCOUNT_GROUPS.map((x) => (
                <optgroup key={x.group} label={x.label}>
                  {TYPES.filter(([, type]) => type.group === x.group).map(([key, { label }]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          )}
        </Field>
        <Field label="Institution" isOptional>
          {(field) => (
            <>
              <input
                {...field}
                className="input"
                list={institutions}
                placeholder="e.g. Tangerine"
                autoComplete="off"
                maxLength={200}
                value={fields.institution}
                onChange={(e) => change({ institution: e.target.value })}
              />
              <datalist id={institutions}>
                {INSTITUTIONS.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </>
          )}
        </Field>
        <Field label="Owner" hint={needsOwner} error={problems.ownerId}>
          {(field) => (
            <select
              {...field}
              className="select"
              value={fields.ownerId}
              onChange={(e) => change({ ownerId: e.target.value })}
            >
              <option value="" disabled={needsOwner !== null}>
                {needsOwner ? "Choose a person" : "Joint (shared)"}
              </option>
              {owners.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.name}
                </option>
              ))}
              {isFormerOwner && <option value={fields.ownerId}>Former member</option>}
            </select>
          )}
        </Field>
        <Field label="Last 4 digits" isOptional error={problems.last4}>
          {(field) => (
            <input
              {...field}
              className="input"
              placeholder="1234"
              inputMode="numeric"
              autoComplete="off"
              maxLength={4}
              value={fields.last4}
              onChange={(e) => change({ last4: e.target.value })}
            />
          )}
        </Field>
        <Field
          label="Date added"
          hint="Earlier transactions don’t change the balance."
          error={problems.startOn}
        >
          {(field) => (
            <DateInput
              field={field}
              max={today}
              value={fields.startOn}
              onChange={(startOn) => change({ startOn })}
            />
          )}
        </Field>
        <Field
          label={`${owed ? "Owed" : "Balance"} at the start of that day`}
          hint={
            owed
              ? "Enter what you owe as a positive number."
              : "Use a negative number if the account is overdrawn."
          }
          error={problems.startBalance}
          prefix={
            account ? (
              account.currency
            ) : (
              <select
                className="select addon-select"
                aria-label="Currency"
                value={fields.currency}
                onChange={(e) => change({ currency: e.target.value as Currency })}
              >
                <option>CAD</option>
                <option>USD</option>
              </select>
            )
          }
        >
          {(field) => (
            <input
              {...field}
              className="input"
              inputMode="decimal"
              placeholder="0.00"
              autoComplete="off"
              value={fields.startBalance}
              onChange={(e) => change({ startBalance: e.target.value })}
            />
          )}
        </Field>
        {group === "credit" && (
          <Field
            label="Credit limit"
            isOptional
            prefix={currencySymbol(fields.currency)}
            error={problems.creditLimit}
          >
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                placeholder="0"
                autoComplete="off"
                value={fields.creditLimit}
                onChange={(e) => change({ creditLimit: e.target.value })}
              />
            )}
          </Field>
        )}
        {owed && (
          <Field label="Interest rate" isOptional suffix="%" error={problems.interestRate}>
            {(field) => (
              <input
                {...field}
                className="input"
                inputMode="decimal"
                placeholder="0.00"
                autoComplete="off"
                value={fields.interestRate}
                onChange={(e) => change({ interestRate: e.target.value })}
              />
            )}
          </Field>
        )}
      </div>
    </RecordDialog>
  );
}
