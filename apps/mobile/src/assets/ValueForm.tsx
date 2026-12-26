import { blankValue, readValue, type ValueFields } from "@moneymap/client/assets/form";
import { METHODS, valueEdit, worthOf } from "@moneymap/client/data/assets";
import type { Asset } from "@moneymap/client/data/model";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import {
  saveEdits,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { BigAmount } from "../ui/BigAmount";
import { DateField } from "../ui/DateField";
import { Fields } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { MethodField } from "./MethodField";
import { ValueHistory } from "./ValueHistory";

export function ValueForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const asset = useHouseholdState((s) => s.records.asset.get(id));
  const canEdit = useCanEdit();
  if (!canEdit || !asset) return <CantEdit what="asset" id={id} needs="" />;
  return <Form asset={asset} />;
}

function Form({ asset }: { asset: Asset }) {
  const router = useRouter();
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const home = useHomeCurrency();
  const today = todayISO();
  const worth = worthOf(asset, records);
  const [fields, setFields] = useState(() => blankValue(today, worth?.method));
  const [problems, setProblems] = useState<Partial<Record<keyof ValueFields, string>>>({});
  const change = (patch: Partial<ValueFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblems({});
  };
  const close = () => router.back();
  const whole = (cents: number) => money(cents, home, { whole: true });

  function submit() {
    const read = readValue(fields, today);
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    const { now } = read;
    void saveEdits(client, [valueEdit(asset.id, now, records)]).then((isSaved) => {
      if (isSaved) toast(`Updated ${asset.name} to ${whole(now.value)}`);
    });
    return true;
  }

  return (
    <FormPage title="Update value" submitLabel="Save value" onSubmit={submit} onClose={close}>
      <View style={styles.now} accessible>
        <Txt look="heading" style={styles.centered}>
          {asset.name}
        </Txt>
        {worth && (
          <Txt look="label" style={styles.centered}>
            {whole(worth.value)} now ·{" "}
            {[METHODS[worth.method], worth.date && fmtDate(worth.date)].filter(Boolean).join(", ")}
          </Txt>
        )}
      </View>
      <BigAmount
        label="New value"
        currency={home}
        error={problems.value}
        autoFocus
        value={fields.value}
        onChange={(value) => change({ value })}
      />
      <Fields>
        <DateField
          label="Valued on"
          error={problems.valuedOn}
          max={today}
          value={fields.valuedOn}
          onChange={(valuedOn) => change({ valuedOn })}
        />
        <MethodField value={fields.method} onChange={(method) => change({ method })} />
      </Fields>
      <ValueHistory asset={asset} />
    </FormPage>
  );
}

const styles = StyleSheet.create({
  now: { alignItems: "center", gap: 2 },
  centered: { textAlign: "center" },
});
