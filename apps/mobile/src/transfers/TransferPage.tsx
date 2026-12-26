import { fmtDate } from "@moneymap/client/lib/dates";
import { money } from "@moneymap/client/lib/money";
import { titleOf } from "@moneymap/client/transfers/form";
import {
  costOf,
  ELSEWHERE,
  isExchange,
  receivedIn,
  receivedOf,
  sentIn,
} from "@moneymap/client/transfers/rows";
import { useRouter } from "expo-router";
import { useTransfers } from "../household/household";
import { MissingPage } from "../records/MissingPage";
import { RecordPage } from "../records/RecordPage";
import { useRecord } from "../records/useRecord";
import type { Fact } from "../ui/Fact";
import { colors } from "../ui/theme";
import { Badges, sentText } from "./TransferLine";

export function TransferPage() {
  const router = useRouter();
  const { rows, home } = useTransfers();
  const { row, back, remove } = useRecord("transfer", rows);
  if (!row) return <MissingPage what="transfer" onBack={back} />;

  const received = receivedOf(row);
  const cost = costOf(row);
  const facts: Fact[] = [
    { label: "From", text: row.from?.name ?? ELSEWHERE },
    { label: "To", text: row.to?.name ?? ELSEWHERE },
    {
      label: cost?.what === "interest" ? "Principal" : "Received",
      text:
        received !== null && (isExchange(row) || cost?.cents)
          ? money(received, receivedIn(row, home))
          : "",
    },
    {
      label: cost?.what === "interest" ? "Interest" : "Fee",
      text: cost?.cents ? money(cost.cents, sentIn(row, home)) : "",
    },
    { label: "Arrived", text: row.receivedOn === row.date ? "" : fmtDate(row.receivedOn) },
    { label: "Description", text: row.description },
  ];
  return (
    <RecordPage
      title="Transfer"
      id={row.id}
      image={<Badges {...row} scale={1.4} />}
      name={titleOf(row)}
      amount={sentText(row, home)}
      amountColor={row.sent === null ? colors.warning : undefined}
      date={row.date}
      facts={facts}
      deleting="It will be removed for everyone in the household, and both balances will change back."
      onEdit={() => router.navigate({ pathname: "/transfer-form/[id]", params: { id: row.id } })}
      onDelete={remove}
      onBack={back}
    />
  );
}
