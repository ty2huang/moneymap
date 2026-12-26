import type { ReactNode } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { Chevron } from "./Row";
import { Txt } from "./Txt";
import { colors } from "./theme";

export interface Fact {
  label: string;
  // Left out if it's empty.
  text: string;
  color?: string | undefined;
  // Before the text, such as a dot.
  image?: ReactNode;
  // Under it, about something to look out for.
  note?: string | undefined;
  // For one that can be changed right there.
  onPress?: (() => void) | undefined;
}

export function FactRow({ label, text, color, image, note, onPress }: Fact) {
  const content = (
    <>
      <View style={styles.line}>
        <Txt look="label">{label}</Txt>
        <View style={styles.value}>
          {image}
          <Txt selectable={!onPress} isNumber color={color} style={styles.text}>
            {text}
          </Txt>
        </View>
        {onPress && <Chevron />}
      </View>
      {note && <Txt look="small">{note}</Txt>}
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
      {...(note && { accessibilityHint: note })}
      style={({ pressed }) => [styles.fact, pressed && styles.pressed]}
      onPress={onPress}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fact: { minHeight: 52, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 12 },
  line: { flexDirection: "row", alignItems: "center", gap: 10 },
  pressed: { backgroundColor: colors.surface2 },
  value: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 8,
    paddingLeft: 6,
  },
  text: { flexShrink: 1, textAlign: "right", fontWeight: "600" },
});
