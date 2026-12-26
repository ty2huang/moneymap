import { useState } from "react";
import { Platform, StyleSheet, TextInput, View } from "react-native";
import { Field } from "./Field";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props {
  label: string;
  length: number;
  // Otherwise it also has letters.
  isNumeric?: boolean;
  value: string;
  error?: string | undefined;
  isReadOnly: boolean;
  onChange: (code: string) => void;
  onSubmit: () => void;
}

const clean = (text: string, isNumeric: boolean) =>
  text.toUpperCase().replace(isNumeric ? /[^0-9]/g : /[^A-Z0-9]/g, "");

// Android's usual keyboard repeats letters when the app changes what's typed, such as to capitals.
const LETTERS = Platform.OS === "android" ? "visible-password" : "ascii-capable";

// A box for each character of a code that's shown on another device.
export function CodeField(props: Props) {
  const { label, length, isNumeric = false, value, error, isReadOnly, onChange, onSubmit } = props;
  const [isFocused, setIsFocused] = useState(false);
  const next = Math.min(value.length, length - 1);
  return (
    <Field label={label} error={error}>
      <View>
        <View
          style={styles.boxes}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {Array.from({ length }, (_, i) => (
            <View
              key={i}
              style={[
                styles.box,
                isFocused && i === next && styles.focused,
                error !== undefined && styles.wrong,
              ]}
            >
              <Txt style={styles.character} allowFontScaling={false}>
                {value[i] ?? ""}
              </Txt>
            </View>
          ))}
        </View>
        <TextInput
          testID={label}
          style={styles.input}
          accessibilityLabel={label}
          autoFocus
          caretHidden
          selectionColor="transparent"
          keyboardType={isNumeric ? "number-pad" : LETTERS}
          autoCapitalize="characters"
          autoComplete="off"
          autoCorrect={false}
          value={value}
          onChangeText={(text) => {
            // Not with the input's readOnly, which closes the keyboard.
            if (!isReadOnly) onChange(clean(text, isNumeric).slice(0, length));
          }}
          onSubmitEditing={onSubmit}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
        />
      </View>
    </Field>
  );
}

const styles = StyleSheet.create({
  boxes: { flexDirection: "row", gap: 8 },
  box: {
    flex: 1,
    height: 52,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  focused: { borderColor: colors.accent, borderWidth: 2 },
  wrong: { borderColor: colors.danger },
  character: { fontSize: 22, lineHeight: 28, fontWeight: "700" },
  // Over the boxes. Its text is so small that a tap anywhere puts the caret after it. Android hides something with no
  // opacity from screen readers.
  input: {
    ...StyleSheet.absoluteFill,
    padding: 0,
    fontSize: 1,
    color: "transparent",
    backgroundColor: "transparent",
  },
});
