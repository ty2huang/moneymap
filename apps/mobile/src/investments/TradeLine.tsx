import { cashChange, isSplit, type TradeRow } from "@moneymap/client/investments/rows";
import { stockLabel } from "@moneymap/client/investments/stocks";
import { money } from "@moneymap/client/lib/money";
import { priceText, sharesText } from "@moneymap/client/lib/shares";
import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { BLUE, GREEN, type Hue } from "../ui/hues";
import { Row } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

// What's beside its symbol, for the lines between rows.
export const BESIDE_SYMBOL = 80;

interface SymbolProps {
  symbol: string;
  hue?: Hue;
  // 1 is for a row.
  scale?: number;
}

export const SymbolTile = ({ symbol, hue = BLUE, scale = 1 }: SymbolProps) => (
  <View
    style={[
      styles.symbol,
      {
        width: 52 * scale,
        height: 40 * scale,
        borderRadius: 13 * scale,
        backgroundColor: hue.back,
      },
    ]}
  >
    <Txt
      color={hue.ink}
      allowFontScaling={false}
      numberOfLines={1}
      adjustsFontSizeToFit
      style={[styles.symbolText, { fontSize: 13 * scale, lineHeight: 18 * scale }]}
    >
      {symbol || "?"}
    </Txt>
  </View>
);

export const hueOf = ({ side }: TradeRow) => (side === "buy" ? BLUE : GREEN);

export function quantityText(row: TradeRow): string {
  const verb = row.side === "buy" ? "Bought" : "Sold";
  if (row.shares === null) return verb;
  const shares = `${verb} ${sharesText(row.shares)}`;
  if (row.price === null) return shares;
  return isSplit(row)
    ? `${sharesText(row.shares)} from a split`
    : `${shares} at ${priceText(row.price, row.currency)}`;
}

export function tradeAmount(row: TradeRow): { text: string; color?: string } {
  const cents = cashChange(row);
  if (cents === null) return { text: "Not complete", color: colors.warning };
  const text = money(cents, row.currency, { signed: true });
  return cents > 0 ? { text, color: colors.success } : { text };
}

interface Props {
  row: TradeRow;
  // Left out where they're all in the same one.
  account?: string;
}

export function TradeLine({ row, account }: Props) {
  const router = useRouter();
  const { text, color } = tradeAmount(row);
  return (
    <Row
      image={<SymbolTile symbol={row.symbol} hue={hueOf(row)} />}
      title={row.name || (row.symbol ? stockLabel(row) : "No symbol")}
      text={[row.name && row.isUnclear && (row.exchange || "Exchange?"), quantityText(row)]
        .filter(Boolean)
        .join(" · ")}
      value={text}
      valueColor={color}
      note={account}
      onPress={() => router.navigate({ pathname: "/trade/[id]", params: { id: row.id } })}
    />
  );
}

const styles = StyleSheet.create({
  symbol: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderCurve: "continuous",
  },
  symbolText: { fontWeight: "700" },
});
