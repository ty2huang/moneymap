import { useState } from "react";
import { Pressable, StyleSheet } from "react-native";
import { InputField } from "../ui/Field";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

interface Props {
  value: string;
  onChange: (text: string) => void;
}

// Most records have none, so there's only a box for it once someone asks.
export function DescriptionField({ value, onChange }: Props) {
  const [had] = useState(value !== "");
  const [isAdding, setIsAdding] = useState(false);
  if (!had && !isAdding) {
    return (
      <Pressable
        accessibilityRole="button"
        style={({ pressed }) => [styles.add, pressed && styles.pressed]}
        onPress={() => setIsAdding(true)}
      >
        <Txt look="strong" color={colors.accent}>
          Add a description
        </Txt>
      </Pressable>
    );
  }
  return (
    <InputField
      label="Description"
      isOptional
      autoFocus={isAdding}
      multiline
      submitBehavior="blurAndSubmit"
      maxLength={5000}
      value={value}
      onChange={onChange}
    />
  );
}

const styles = StyleSheet.create({
  add: { minHeight: 54, justifyContent: "center", paddingHorizontal: 16 },
  pressed: { backgroundColor: colors.surface2 },
});
