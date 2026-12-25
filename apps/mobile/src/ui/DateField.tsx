import { fmtDate, isoDate, toLocalDate } from "@moneymap/client/lib/dates";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { BoxButton, Field } from "./Field";
import { card, colors } from "./theme";

interface Props {
  label: string;
  hint?: string;
  error?: string | undefined;
  value: string;
  // The last day that can be chosen.
  max?: string;
  onChange: (date: string) => void;
}

// Android's calendar is a dialog of its own, and iOS's is a view that goes in the form.
export function DateField({ label, hint, error, value, max, onChange }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const picker = {
    mode: "date" as const,
    value: toLocalDate(value),
    ...(max && { maximumDate: toLocalDate(max) }),
    onValueChange: (_: unknown, date: Date) => onChange(isoDate(date)),
  };
  const open = () => {
    if (Platform.OS === "android") DateTimePickerAndroid.open(picker);
    else setIsOpen((now) => !now);
  };
  return (
    <Field label={label} hint={hint} error={error}>
      <BoxButton
        label={label}
        text={fmtDate(value, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
        icon="calendar"
        hasError={Boolean(error)}
        onPress={open}
      />
      {isOpen && (
        <View style={[card, styles.calendar]}>
          <DateTimePicker
            {...picker}
            display="inline"
            accentColor={colors.accent}
            themeVariant="light"
          />
        </View>
      )}
    </Field>
  );
}

const styles = StyleSheet.create({ calendar: { padding: 8, alignItems: "center" } });
