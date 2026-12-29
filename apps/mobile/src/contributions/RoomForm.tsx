import {
  blankRoom,
  type RoomFields,
  type RoomProblems,
  readRoom,
  roomEdit,
  withPlan,
} from "@moneymap/client/contributions/form";
import { entriesOf, entryText, roomKey } from "@moneymap/client/contributions/rooms";
import { canEditRecords } from "@moneymap/client/data/client";
import type { Plan } from "@moneymap/client/data/model";
import { cad, PLAN_KEYS, PLANS } from "@moneymap/client/data/plans";
import { fetchRooms } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { firstName } from "@moneymap/client/lib/words";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useHouseholdState,
  useReport,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { BigAmount } from "../ui/BigAmount";
import { confirm } from "../ui/confirm";
import { DatedAmounts } from "../ui/DatedAmounts";
import { DateField } from "../ui/DateField";
import { Fields, InputField, SelectField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Segments } from "../ui/Segments";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";

const PLAN_OPTIONS = PLAN_KEYS.map((key) => ({ key, label: PLANS[key].label }));

// Both or neither. Without them, the person chooses.
type Params = { plan?: Plan; userId?: string };

export function RoomForm() {
  const { plan, userId } = useLocalSearchParams<Params>();
  const canEdit = useHasEditAccess();
  if (!canEdit) return <CantEdit what="room" id="" needs="" />;
  return <Form whose={plan && userId ? { plan, userId } : null} />;
}

function Form({ whose }: { whose: { plan: Plan; userId: string } | null }) {
  const router = useRouter();
  const { client, people, me } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useHouseholdState(canEditRecords);
  const rooms = useReport(["rooms"], fetchRooms);
  const today = todayISO();
  const [fields, setFields] = useState(() =>
    blankRoom(whose ?? { plan: "tfsa", userId: me.userId }, today),
  );
  const [problems, setProblems] = useState<RoomProblems>({});
  const change = (patch: Partial<RoomFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblems({});
  };
  const close = () => router.back();
  const { plan, userId } = fields;
  const { label, source } = PLANS[plan];
  const person = people.find((p) => p.userId === userId);
  const now = rooms?.people.find((room) => roomKey(room) === roomKey(fields))?.now;
  const entered = entriesOf(fields, records);

  function submit() {
    const read = readRoom(fields, today);
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    void saveEdits(client, [roomEdit(read.values, records)]).then((isSaved) => {
      if (isSaved) toast(`Saved the ${label} room`);
    });
    return true;
  }

  function remove(id: string, date: string) {
    const epoch = client.epoch;
    confirm({
      title: "Delete this room?",
      text: `It’s the one entered for ${fmtDate(date)}.`,
      action: "Delete",
      isDanger: true,
      onConfirm: () => {
        if (client.epoch !== epoch || !canEditRecords(client.store.getState())) {
          toast("Couldn’t delete this entry. Check the history and try again.", "bad");
          return;
        }
        void saveEdits(client, [{ op: "delete", kind: "roomEntry", id }]);
      },
    });
  }
  return (
    <FormPage
      title={
        whose
          ? `${person ? `${firstName(person)}’s` : "Former member’s"} ${label} room`
          : "Set someone’s room"
      }
      submitLabel="Save room"
      onSubmit={submit}
      onClose={close}
    >
      {!whose && (
        <>
          <Segments
            options={PLAN_OPTIONS}
            value={plan}
            onChange={(plan) => change(withPlan(plan, today))}
          />
          <SelectField
            label="Person"
            options={people
              .filter((p) => !p.hasLeft)
              .map(({ userId, name }) => ({ key: userId, label: name }))}
            value={userId}
            onChange={(userId) => change({ userId })}
          />
        </>
      )}
      <BigAmount
        label="Room left"
        canBeNegative
        currency="CAD"
        error={problems.amount}
        autoFocus={Boolean(whose)}
        value={fields.amount}
        onChange={(amount) => change({ amount })}
      />
      <Fields>
        <DateField
          label="As of"
          hint={
            now
              ? `${cad(Math.abs(now.left))} ${now.left < 0 ? "over" : "left"} today, from ${cad(now.start)} on ${fmtDate(now.from)}.`
              : undefined
          }
          error={problems.asOf}
          max={today}
          value={fields.asOf}
          onChange={(asOf) => change({ asOf })}
        />
        {plan === "fhsa" && (
          <InputField
            label="Lifetime room left"
            prefix="$"
            error={problems.lifetimeLeft}
            inputMode="decimal"
            autoComplete="off"
            placeholder="40000"
            value={fields.lifetimeLeft}
            onChange={(lifetimeLeft) => change({ lifetimeLeft })}
          />
        )}
      </Fields>
      <Txt look="small">{source}</Txt>
      {entered.length > 0 && (
        <DatedAmounts
          title="Room entered before"
          items={entered.map((entry) => ({
            id: entry.id,
            date: entry.asOf,
            text: entryText(entry),
            onDelete: canEdit ? () => remove(entry.id, entry.asOf) : undefined,
          }))}
        />
      )}
    </FormPage>
  );
}
