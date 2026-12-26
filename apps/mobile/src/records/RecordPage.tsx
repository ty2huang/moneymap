import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { History } from "../history/History";
import { useCanEdit } from "../household/household";
import { longDate } from "../lists/days";
import { IconButton } from "../ui/Button";
import { Part, Rows } from "../ui/Card";
import { confirm } from "../ui/confirm";
import { Page } from "../ui/Page";
import { Chevron } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

export interface Fact {
  label: string;
  // Left out if it's empty.
  text: string;
  color?: string;
  // For one that can be changed right there.
  onPress?: (() => void) | undefined;
}

interface Props {
  // What it is, such as "Transfer".
  title: string;
  id: string;
  image: ReactNode;
  name: string;
  amount: string;
  amountColor?: string | undefined;
  date: string;
  facts: readonly Fact[];
  children?: ReactNode;
  // What the person is asked before it's deleted.
  deleting: string;
  onEdit: () => void;
  onDelete: () => void;
  onBack: () => void;
}

// Everything about a transaction, transfer or trade.
export function RecordPage(props: Props) {
  const { title, id, image, name, amount, amountColor, date, facts, children } = props;
  const { deleting, onEdit, onDelete, onBack } = props;
  const canEdit = useCanEdit();
  return (
    <Page
      title={title}
      onBack={onBack}
      action={
        canEdit && (
          <View style={styles.actions}>
            <IconButton
              icon="trash"
              label="Delete"
              onPress={() =>
                confirm({
                  title: `Delete this ${title.toLowerCase()}?`,
                  text: deleting,
                  action: "Delete",
                  isDanger: true,
                  onConfirm: onDelete,
                })
              }
            />
            <IconButton icon="pencil" label="Edit" onPress={onEdit} />
          </View>
        )
      }
    >
      <View style={styles.top} accessible>
        {image}
        <Txt look="heading" style={styles.name}>
          {name}
        </Txt>
        <Txt
          isNumber
          color={amountColor}
          numberOfLines={1}
          adjustsFontSizeToFit
          style={styles.amount}
        >
          {amount}
        </Txt>
        <Txt color={colors.text3}>{longDate(date)}</Txt>
      </View>
      <Rows inset={16}>
        {facts
          .filter(({ text }) => text !== "")
          .map((fact) => (
            <FactRow key={fact.label} {...fact} />
          ))}
      </Rows>
      {children}
      <Part title="History">
        <History id={id} />
      </Part>
    </Page>
  );
}

function FactRow({ label, text, color, onPress }: Fact) {
  const content = (
    <>
      <Txt look="label">{label}</Txt>
      <Txt selectable={!onPress} isNumber color={color} style={styles.factText}>
        {text}
      </Txt>
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.fact} accessible>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${text}`}
      style={({ pressed }) => [styles.fact, styles.button, pressed && styles.pressed]}
      onPress={onPress}
    >
      {content}
      <Chevron />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row" },
  top: { alignItems: "center", gap: 6, paddingTop: 4 },
  name: { paddingTop: 6, fontSize: 18, textAlign: "center" },
  amount: { fontSize: 42, lineHeight: 48, fontWeight: "700", letterSpacing: -1.2 },
  fact: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  button: { gap: 10 },
  pressed: { backgroundColor: colors.surface2 },
  factText: { flex: 1, textAlign: "right", fontWeight: "600" },
});
