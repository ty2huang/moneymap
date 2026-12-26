import type { ReactNode } from "react";
import { Pressable, type StyleProp, StyleSheet, View, type ViewStyle } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props {
  image?: ReactNode;
  title: string;
  // Lets a title that says it all go on in more lines.
  isLong?: boolean;
  text?: string | undefined;
  // Under the text, such as a pill.
  children?: ReactNode;
  // On the right, with a note under it.
  value?: string | undefined;
  valueColor?: string | undefined;
  note?: string | undefined;
  noteColor?: string | undefined;
  after?: ReactNode;
  // Something that isn't used anymore.
  isFaded?: boolean;
  isExpanded?: boolean;
  testID?: string;
  style?: StyleProp<ViewStyle>;
  onPress?: (() => void) | undefined;
}

export function Row(props: Props) {
  const {
    image,
    title,
    isLong = false,
    text,
    children,
    value,
    valueColor,
    note,
    noteColor,
    after,
  } = props;
  const { isFaded = false, isExpanded, testID, style, onPress } = props;
  const faded = isFaded && styles.faded;
  const content = (
    <>
      {image}
      <View style={[styles.texts, faded]}>
        <Txt look="strong" numberOfLines={isLong ? 3 : 1}>
          {title}
        </Txt>
        {text ? (
          <Txt look="small" numberOfLines={1}>
            {text}
          </Txt>
        ) : null}
        {children}
      </View>
      {value !== undefined && (
        <View style={[styles.values, faded]}>
          <Txt look="strong" isNumber color={valueColor} numberOfLines={1}>
            {value}
          </Txt>
          {note ? (
            <Txt look="small" isNumber color={noteColor} numberOfLines={1}>
              {note}
            </Txt>
          ) : null}
        </View>
      )}
      {after && <View style={styles.after}>{after}</View>}
    </>
  );
  if (!onPress) {
    return (
      <View testID={testID} style={[styles.row, style]} accessible={!after}>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      {...(isExpanded !== undefined && { accessibilityState: { expanded: isExpanded } })}
      style={({ pressed }) => [styles.row, style, pressed && styles.pressed]}
      onPress={onPress}
    >
      {content}
    </Pressable>
  );
}

export const Chevron = ({ isDown = false }: { isDown?: boolean }) => (
  <Icon name={isDown ? "chevronDown" : "chevronRight"} size={18} color={colors.text3} />
);

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  texts: { flex: 1, minWidth: 0 },
  // A long name gives way to its amount, which has to stay whole.
  values: { flexShrink: 0, maxWidth: "55%", alignItems: "flex-end" },
  after: { flexDirection: "row", alignItems: "center", gap: 12 },
  faded: { opacity: 0.55 },
});
