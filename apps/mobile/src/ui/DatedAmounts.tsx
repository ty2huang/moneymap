import { fmtDate } from "@moneymap/client/lib/dates";
import { StyleSheet, View } from "react-native";
import { IconButton } from "./Button";
import { Card, Part, Rows } from "./Card";
import { Txt } from "./Txt";
import { colors } from "./theme";

export interface DatedAmount {
  id: string;
  date: string;
  text: string;
  // Where it came from.
  note?: string;
  // Left out for one that can't be deleted.
  onDelete?: (() => void) | undefined;
}

interface Props {
  // Left out where something above it says it.
  title?: string;
  items: readonly DatedAmount[];
}

// The latest first. Those on the same day keep their order.
export function DatedAmounts({ title, items }: Props) {
  const inOrder = [...items].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const list = (
    <>
      {inOrder.length ? (
        <Rows inset={16}>
          {inOrder.map(({ id, date, text, note, onDelete }) => (
            <View key={id} style={styles.row}>
              <View style={styles.texts} accessible>
                <Txt look="strong" isNumber>
                  {text}
                </Txt>
                <Txt look="small">{[fmtDate(date), note].filter(Boolean).join(" · ")}</Txt>
              </View>
              {onDelete && (
                <IconButton
                  icon="trash"
                  label={`Delete the one from ${fmtDate(date)}`}
                  color={colors.text3}
                  onPress={onDelete}
                />
              )}
            </View>
          ))}
        </Rows>
      ) : (
        <Card isPadded>
          <Txt look="label">There’s nothing here yet.</Txt>
        </Card>
      )}
    </>
  );
  return title ? <Part title={title}>{list}</Part> : list;
}

const styles = StyleSheet.create({
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 8,
  },
  texts: { flex: 1 },
});
