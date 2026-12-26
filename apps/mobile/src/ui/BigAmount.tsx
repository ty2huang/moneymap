import type { Currency } from "@moneymap/client/lib/money";
import { StyleSheet, TextInput, View } from "react-native";
import { Problem } from "./Field";
import { SIGNED_KEYBOARD } from "./signedKeyboard";
import { Txt } from "./Txt";
import { colors, FONT } from "./theme";

interface Props {
  // Such as "Amount".
  label: string;
  currency: Currency;
  error?: string | undefined;
  autoFocus?: boolean;
  // Lets it be typed with a minus.
  canBeNegative?: boolean;
  value: string;
  onChange: (text: string) => void;
}

// Longer ones wouldn't fit in the largest size.
const LONG = 10;

// What a form is mostly about.
export const BigAmount = (props: Props) => {
  const { label, currency, error, autoFocus, canBeNegative = false, value, onChange } = props;
  return (
    <View style={styles.amount}>
      <Txt look="small" color={error ? colors.danger : colors.text3} style={styles.label}>
        {label} in {currency}
      </Txt>
      <TextInput
        testID={label}
        accessibilityLabel={`${label} in ${currency}`}
        keyboardType={canBeNegative ? SIGNED_KEYBOARD : "decimal-pad"}
        autoComplete="off"
        autoFocus={autoFocus ?? false}
        maxFontSizeMultiplier={1.2}
        placeholder="0.00"
        placeholderTextColor="#8b9a95"
        // Android would draw it through the middle of the placeholder.
        caretHidden={!value}
        selectionColor={colors.accent}
        style={[styles.input, value.length > LONG && styles.long]}
        value={value}
        onChangeText={onChange}
      />
      {error && <Problem text={error} />}
    </View>
  );
};

const styles = StyleSheet.create({
  amount: { alignItems: "center", paddingVertical: 8 },
  label: { fontSize: 14 },
  input: {
    width: "100%",
    minHeight: 68,
    padding: 0,
    textAlign: "center",
    fontFamily: FONT,
    fontSize: 54,
    fontWeight: "700",
    letterSpacing: -1.5,
    color: colors.text,
  },
  long: { fontSize: 38 },
});
