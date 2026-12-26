import type { Account } from "@moneymap/client/data/model";
import type { Holding } from "@moneymap/client/data/reports";
import { gapIn, type HeldStock, sumsOf } from "@moneymap/client/holdings/positions";
import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { priceText, roundedPrice, sharesText } from "@moneymap/client/lib/shares";
import { StyleSheet, View } from "react-native";
import { SymbolTile } from "../investments/TradeLine";
import { changeColor, changeText } from "../ui/change";
import { Pill } from "../ui/Pill";
import { Row } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { nameOf } from "./view";

interface Props {
  stock: HeldStock;
  accounts: ReadonlyMap<string, Account>;
  home: Currency;
  canEdit: boolean;
  onOpen: () => void;
}

// One stock, with the accounts under it if it's in several.
export function StockLine({ stock, accounts, home, canEdit, onOpen }: Props) {
  const { symbol, exchange, currency, parts, price, averagePrice, value, gain, cost } = stock;
  const accountName = ({ accountId }: Holding) => accounts.get(accountId)?.name ?? "";
  const gap = gapIn(stock, accountName);
  const amount = [
    sharesText(stock.shares),
    price !== null && ` × ${priceText(price, currency)}`,
  ].filter(Boolean);
  const share = gain !== null && cost ? ` · ${percent(Math.abs(gain / cost))}` : "";
  return (
    <View>
      <Row
        image={<SymbolTile symbol={symbol} />}
        title={nameOf(stock)}
        text={[stock.isUnclear && (exchange || "Exchange?"), amount.join("")]
          .filter(Boolean)
          .join(" · ")}
        value={value === null ? "—" : money(value, home, { whole: true })}
        note={
          gain !== null
            ? changeText(gain, home) + share
            : price === null && canEdit
              ? "Add a price"
              : undefined
        }
        noteColor={gain === null ? colors.warning : changeColor(gain)}
        onPress={onOpen}
      >
        {averagePrice !== null && (
          <Txt look="small" isNumber numberOfLines={1}>
            {stock.shares < 0 ? "Sold" : "Bought"} at{" "}
            {priceText(roundedPrice(averagePrice), currency)}
          </Txt>
        )}
        {gap && <Pill parts={[gap.label]} tone="warning" />}
      </Row>
      {parts.length > 1 && (
        <View style={styles.parts}>
          {parts.map((part) => {
            const sums = sumsOf(part);
            return (
              <View key={part.accountId} style={styles.part} accessible>
                <View style={styles.texts}>
                  <Txt style={styles.name} numberOfLines={1}>
                    {accountName(part)}
                  </Txt>
                  <Txt look="small" isNumber>
                    {sharesText(part.shares)} shares
                  </Txt>
                </View>
                <View style={styles.values}>
                  <Txt isNumber style={styles.name}>
                    {sums.value === null ? "—" : money(sums.value, home, { whole: true })}
                  </Txt>
                  {sums.gain !== null && (
                    <Txt look="small" isNumber color={changeColor(sums.gain)}>
                      {changeText(sums.gain, home)}
                    </Txt>
                  )}
                </View>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  parts: { paddingVertical: 5, backgroundColor: colors.surface2 },
  part: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 80,
    paddingRight: 16,
    paddingVertical: 6,
  },
  texts: { flex: 1 },
  values: { alignItems: "flex-end" },
  name: { fontWeight: "600" },
});
