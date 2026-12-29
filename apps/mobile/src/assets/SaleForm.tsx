import { readSale, type SaleFields } from "@moneymap/client/assets/form";
import { worthOf } from "@moneymap/client/data/assets";
import type { Asset } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { centsText } from "@moneymap/client/lib/money";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  saveEdits,
  useHasEditAccess,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { BigAmount } from "../ui/BigAmount";
import { DateField } from "../ui/DateField";
import { FormPage } from "../ui/FormPage";
import { Notice } from "../ui/Notice";
import { toast } from "../ui/toast";

export function SaleForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const asset = useHouseholdState((s) => s.records.asset.get(id));
  const canEdit = useHasEditAccess();
  if (!canEdit || !asset) return <CantEdit what="asset" id={id} needs="" />;
  return <Form asset={asset} />;
}

function Form({ asset }: { asset: Asset }) {
  const router = useRouter();
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const home = useHomeCurrency();
  const today = todayISO();
  const [fields, setFields] = useState<SaleFields>(() => {
    const worth = worthOf(asset, records);
    return { price: worth ? centsText(worth.value) : "", soldOn: today };
  });
  const [problems, setProblems] = useState<Partial<SaleFields>>({});
  const change = (patch: Partial<SaleFields>) => {
    setFields((now) => ({ ...now, ...patch }));
    setProblems({});
  };
  const close = () => router.back();
  const loan = asset.loanId && records.account.get(asset.loanId);

  function submit() {
    const read = readSale(fields, asset, today);
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    const edit = { op: "update", kind: "asset", id: asset.id, patch: read.sale } as const;
    void saveEdits(client, [edit]).then((isSaved) => {
      if (isSaved) toast(`Marked ${asset.name} as sold`);
    });
    return true;
  }

  return (
    <FormPage
      title={`Mark ${asset.name} as sold`}
      submitLabel="Mark as sold"
      onSubmit={submit}
      onClose={close}
    >
      <BigAmount
        label="Sale price"
        currency={home}
        error={problems.price}
        value={fields.price}
        onChange={(price) => change({ price })}
      />
      <DateField
        label="Sale date"
        error={problems.soldOn}
        max={today}
        value={fields.soldOn}
        onChange={(soldOn) => change({ soldOn })}
      />
      <Notice
        text={[
          "It drops out of your totals but stays on record. Add the money you got as income, in the account it went to.",
          loan &&
            `If ${loan.name} was paid off with the sale, add that as a transfer, then disable the loan.`,
        ]
          .filter(Boolean)
          .join(" ")}
      />
    </FormPage>
  );
}
