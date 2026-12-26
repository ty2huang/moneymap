import { fmtDate, isoDate, todayISO, toLocalDate } from "@moneymap/client/lib/dates";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { useState } from "react";
import { Platform, StyleSheet, View } from "react-native";
import { TextLink } from "./Button";
import { BoxButton } from "./Field";
import { colors } from "./theme";

interface Props {
  label: string;
  isOptional?: boolean;
  hint?: string;
  // Lets someone take the date out again.
  canClear?: boolean;
  error?: string | undefined;
  // Empty until one is chosen.
  value: string;
  // The last day that can be chosen.
  max?: string;
  onChange: (date: string) => void;
}

// Android's calendar is a dialog of its own, and iOS's is a view that goes in the form.
export function DateField({ value, max, canClear = false, onChange, ...field }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const picker = {
    mode: "date" as const,
    value: toLocalDate(value || todayISO()),
    ...(max && { maximumDate: toLocalDate(max) }),
    onValueChange: (_: unknown, date: Date) => onChange(isoDate(date)),
  };
  const open = () => {
    if (Platform.OS === "android") DateTimePickerAndroid.open(picker);
    else setIsOpen((now) => !now);
  };
  return (
    <View>
      <BoxButton
        {...field}
        text={
          value
            ? fmtDate(value, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
            : "Choose a date"
        }
        isEmpty={!value}
        icon="calendar"
        onPress={open}
      />
      {canClear && value !== "" && (
        <View style={styles.clear}>
          <TextLink label="Clear the date" onPress={() => onChange("")} />
        </View>
      )}
      {isOpen && (
        <View style={styles.calendar}>
          <DateTimePicker
            {...picker}
            display="inline"
            accentColor={colors.accent}
            themeVariant="light"
          />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  clear: { alignItems: "flex-start", paddingHorizontal: 16, paddingBottom: 14 },
  calendar: { padding: 8, alignItems: "center" },
});
