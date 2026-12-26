import { canHaveLoan, equityShare, type Owed } from "@moneymap/client/assets/worth";
import { ASSET_TYPES, METHODS, worthOf } from "@moneymap/client/data/assets";
import type { Account, Asset } from "@moneymap/client/data/model";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { StyleSheet, View } from "react-native";
import { useHousehold, useHouseholdState } from "../household/household";
import { ownerText } from "../household/owners";
import { Bar } from "../ui/Bar";
import { IconButton, TextLink } from "../ui/Button";
import { Card } from "../ui/Card";
import { Pill } from "../ui/Pill";
import { Txt } from "../ui/Txt";
import { AssetTile } from "./AssetTile";

interface Props {
  asset: Asset;
  loan: Account | undefined;
  owed: Owed;
  home: Currency;
  // Left out for people who can't edit.
  onLinkLoan: (() => void) | undefined;
  onOpenMenu: () => void;
}

export function AssetCard({ asset, loan, owed, home, onLinkLoan, onOpenMenu }: Props) {
  const { people } = useHousehold();
  const worth = useHouseholdState((s) => worthOf(asset, s.records)?.value ?? null);
  const about = useHouseholdState((s) => aboutWorth(asset, s.records));
  const { name, type, purchasePrice, purchasedOn, soldOn, soldPrice, notes } = asset;
  const now = soldOn ? soldPrice : worth;
  const whole = (cents: number) => money(cents, home, { whole: true });
  const change = now !== null && purchasePrice ? (now - purchasePrice) / purchasePrice : null;
  return (
    <Card isPadded style={styles.card}>
      <View style={styles.head}>
        <AssetTile type={type} />
        <View style={styles.texts} accessible>
          <Txt look="strong" numberOfLines={2}>
            {name}
          </Txt>
          <Txt look="small">
            {ASSET_TYPES[type].label} · {ownerText(asset.ownerId, people)}
          </Txt>
        </View>
        <IconButton icon="more" label={`Actions for ${name}`} onPress={onOpenMenu} />
      </View>
      <View style={styles.worth}>
        <View style={styles.texts} accessible>
          <Txt look="title" isNumber numberOfLines={1} adjustsFontSizeToFit>
            {now === null ? "—" : whole(now)}
          </Txt>
        </View>
        {change !== null && (
          <Pill
            isLarge
            parts={[
              `${change < 0 ? "−" : "+"}${percent(Math.abs(change))}`,
              purchasedOn ? `since ${purchasedOn.slice(0, 4)}` : "since you bought it",
            ]}
            tone={change < 0 ? "down" : "good"}
          />
        )}
        <Txt look="small" style={styles.about}>
          {about}
        </Txt>
      </View>
      {!soldOn && loan && <Equity value={now} loan={loan} owed={owed} home={home} />}
      {!soldOn && !loan && canHaveLoan(asset) && onLinkLoan && (
        <TextLink label="Link a mortgage or loan" onPress={onLinkLoan} />
      )}
      {(purchasePrice !== null || purchasedOn) && (
        <Txt look="small">
          Bought
          {purchasePrice !== null && ` for ${whole(purchasePrice)}`}
          {purchasedOn && ` in ${fmtDate(purchasedOn, { month: "long", year: "numeric" })}`}
        </Txt>
      )}
      {notes !== "" && <Txt look="label">{notes}</Txt>}
    </Card>
  );
}

function aboutWorth(asset: Asset, records: Parameters<typeof worthOf>[1]): string {
  if (asset.soldOn) return `Sold on ${fmtDate(asset.soldOn)}`;
  const worth = worthOf(asset, records);
  if (!worth) return "No value yet";
  return [METHODS[worth.method], worth.date && fmtDate(worth.date)].filter(Boolean).join(" · ");
}

interface EquityProps {
  value: number | null;
  loan: Account;
  owed: Owed;
  home: Currency;
}

function Equity({ value, loan, owed, home }: EquityProps) {
  const whole = (cents: number) => money(cents, home, { whole: true });
  if (owed == null) {
    return (
      <Txt look="small">
        {owed === null ? `No exchange rate for ${loan.name} yet` : "Adding it up…"}
      </Txt>
    );
  }
  return (
    <View
      style={styles.equity}
      accessible
      accessibilityLabel={equityLabel(value, owed, loan, home)}
    >
      {value !== null && <Bar share={equityShare(value, owed)} back="#f3cfae" />}
      <View style={styles.sides}>
        {value !== null && (
          <Txt look="small">
            <Txt style={styles.amount}>{whole(value - owed)}</Txt> yours
          </Txt>
        )}
        <Txt look="small">
          <Txt style={styles.amount}>{whole(owed)}</Txt> owed
        </Txt>
      </View>
    </View>
  );
}

function equityLabel(value: number | null, owed: number, loan: Account, home: Currency) {
  const whole = (cents: number) => money(cents, home, { whole: true });
  const debt = `${whole(owed)} owed on ${loan.name}`;
  return value === null ? debt : `${whole(value - owed)} yours, ${debt}`;
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  head: { flexDirection: "row", alignItems: "center", gap: 12, marginRight: -8 },
  texts: { flex: 1 },
  worth: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 12 },
  about: { width: "100%" },
  equity: { gap: 6 },
  sides: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  amount: { fontSize: 14, fontWeight: "600" },
});
