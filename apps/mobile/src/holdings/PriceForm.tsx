import { shareKey } from "@moneymap/client/data/prices";
import { isDownloaded, type Position, stocksIn } from "@moneymap/client/holdings/positions";
import {
  type PriceProblems,
  readPrices,
  type TypedPrices,
  typedPrice,
} from "@moneymap/client/holdings/prices";
import { todayISO } from "@moneymap/client/lib/dates";
import { currencySymbol } from "@moneymap/client/lib/money";
import { priceText } from "@moneymap/client/lib/shares";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import {
  saveEdits,
  useHasEditAccess,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { CantEdit } from "../records/CantEdit";
import { DateField } from "../ui/DateField";
import { Fields, InputField } from "../ui/Field";
import { FormPage } from "../ui/FormPage";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { usePositionsAnswer } from "./usePositions";

export function PriceForm() {
  // Its shareKey. Left out for every one without a price that comes by itself.
  const { share } = useLocalSearchParams<{ share?: string }>();
  const canEdit = useHasEditAccess();
  const isLive = useHouseholdState((s) => s.status === "live");
  const { positions, isError } = usePositionsAnswer();
  // As they were when the form opened, because working them out again can fail while someone types.
  const [stocks, setStocks] = useState<readonly Position[]>();
  if (!stocks && positions) {
    setStocks(
      stocksIn(positions).filter((h) =>
        share === undefined ? !isDownloaded(h) : shareKey(h) === share,
      ),
    );
  }
  if (canEdit && stocks?.length) return <Form stocks={stocks} />;
  const why = stocks
    ? "You don’t hold this anymore."
    : !isLive
      ? "You can do this once you’re connected to your home server again."
      : isError
        ? "Your home server couldn’t say what you hold. Try again."
        : "Loading what you hold…";
  return <CantEdit what="price" id="new" needs={why} />;
}

function Form({ stocks }: { stocks: readonly Position[] }) {
  const router = useRouter();
  const { client } = useHousehold();
  const { records } = client.store.getState();
  const today = todayISO();
  const [typed, setTyped] = useState<TypedPrices>({ date: today, texts: {} });
  const [problems, setProblems] = useState<PriceProblems>({ prices: {} });
  const change = (patch: Partial<TypedPrices>) => {
    setTyped((now) => ({ ...now, ...patch }));
    setProblems({ prices: {} });
  };
  const close = () => router.back();
  const [only] = stocks.length === 1 ? stocks : [];

  function submit() {
    const read = readPrices(stocks, typed, records, today);
    if ("problems" in read) {
      setProblems(read.problems);
      return false;
    }
    close();
    const { edits } = read;
    if (edits.length) {
      void saveEdits(client, edits).then((isSaved) => {
        if (isSaved) toast(edits.length === 1 ? "Price saved" : `${edits.length} prices saved`);
      });
    }
    return true;
  }

  return (
    <FormPage
      title={only ? `Price of ${only.symbol}` : "Type in prices"}
      submitLabel="Save"
      onSubmit={submit}
      onClose={close}
    >
      {!only && (
        <Txt look="label">Leave out any that haven’t changed. They keep their latest price.</Txt>
      )}
      <DateField
        label="Price at the end of"
        hint="Used for your balances from this day on, until there’s a newer price."
        error={problems.date}
        max={today}
        value={typed.date}
        onChange={(date) => change({ date })}
      />
      <Fields>
        {stocks.map((stock) => (
          <InputField
            key={shareKey(stock)}
            label={stock.exchange ? `${stock.symbol} on ${stock.exchange}` : stock.symbol}
            error={problems.prices[shareKey(stock)]}
            prefix={currencySymbol(stock.currency)}
            inputMode="decimal"
            autoComplete="off"
            autoFocus={Boolean(only)}
            placeholder={
              stock.price === null ? "0.00" : `${priceText(stock.price, stock.currency)} now`
            }
            value={typedPrice(stock, typed, records)}
            onChange={(text) => change({ texts: { ...typed.texts, [shareKey(stock)]: text } })}
          />
        ))}
      </Fields>
    </FormPage>
  );
}
