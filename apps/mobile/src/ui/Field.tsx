import { type ReactNode, use, useState } from "react";
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { FormContext } from "./form";
import { Icon } from "./Icon";
import { Chooser, type Option } from "./Sheet";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface FieldProps {
  label: string;
  isOptional?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}

export const Field = ({ label, isOptional, hint, error, children }: FieldProps) => (
  <View style={styles.field}>
    <View style={styles.labels}>
      <Txt look="label" style={styles.label}>
        {label}
      </Txt>
      {isOptional && <Txt look="small">Optional</Txt>}
    </View>
    {children}
    {hint && !error && <Txt look="small">{hint}</Txt>}
    {error && <Problem text={error} />}
  </View>
);

function Problem({ text }: { text: string }) {
  const { attempt, reveal } = use(FormContext);
  return (
    <Txt key={attempt} ref={reveal} look="small" color={colors.danger}>
      {text}
    </Txt>
  );
}

interface InputProps
  extends Omit<TextInputProps, "value" | "onChange" | "onChangeText" | "style">,
    Omit<FieldProps, "children"> {
  value: string;
  onChange: (text: string) => void;
  // Such as "$" or "%".
  prefix?: string;
  suffix?: string;
  // Under the box, such as suggestions.
  children?: ReactNode;
}

export function InputField(props: InputProps) {
  const { label, isOptional, hint, error, value, onChange, prefix, suffix, children, ...input } =
    props;
  const [isFocused, setIsFocused] = useState(false);
  return (
    <Field label={label} isOptional={isOptional ?? false} hint={hint} error={error}>
      <View style={[styles.box, isFocused && styles.focused, error && styles.wrong]}>
        {prefix && <Txt color={colors.text3}>{prefix}</Txt>}
        <TextInput
          testID={label}
          {...input}
          style={styles.input}
          accessibilityLabel={label}
          placeholderTextColor={colors.text3}
          value={value}
          onChangeText={onChange}
          onFocus={(e) => {
            setIsFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setIsFocused(false);
            input.onBlur?.(e);
          }}
        />
        {suffix && <Txt color={colors.text3}>{suffix}</Txt>}
      </View>
      {children}
    </Field>
  );
}

interface BoxButtonProps {
  label: string;
  text: string;
  isEmpty?: boolean;
  icon?: "chevronDown" | "calendar";
  hasError?: boolean;
  onPress: () => void;
}

export const BoxButton = (props: BoxButtonProps) => {
  const { label, text, isEmpty, icon = "chevronDown", hasError, onPress } = props;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${text}`}
      style={({ pressed }) => [styles.box, hasError && styles.wrong, pressed && styles.pressed]}
      onPress={onPress}
    >
      <Txt style={styles.boxText} numberOfLines={1} color={isEmpty ? colors.text3 : colors.text}>
        {text}
      </Txt>
      <Icon name={icon} size={18} color={colors.text3} />
    </Pressable>
  );
};

interface SelectProps<K extends string | null> extends Omit<FieldProps, "children"> {
  options: readonly Option<K>[];
  value: K;
  onChange: (key: K) => void;
  // What the box says, if that's not the chosen option's name.
  text?: string;
}

export function SelectField<K extends string | null>(props: SelectProps<K>) {
  const { options, value, onChange, text, ...field } = props;
  const [isOpen, setIsOpen] = useState(false);
  const chosen = text ?? options.find(({ key }) => key === value)?.label ?? "";
  return (
    <Field {...field}>
      <BoxButton
        label={field.label}
        text={chosen}
        isEmpty={value === null}
        hasError={Boolean(field.error)}
        onPress={() => setIsOpen(true)}
      />
      {isOpen && (
        <Chooser
          title={field.label}
          options={options}
          chosen={value}
          onChoose={onChange}
          onClose={() => setIsOpen(false)}
        />
      )}
    </Field>
  );
}

interface SegmentsProps<K extends string> {
  options: readonly { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}

export const Segments = <K extends string>({ options, value, onChange }: SegmentsProps<K>) => (
  <View style={styles.segments} accessibilityRole="radiogroup">
    {options.map(({ key, label }) => (
      <Pressable
        key={key}
        accessibilityRole="radio"
        accessibilityState={{ checked: key === value }}
        style={[styles.segment, key === value && styles.segmentOn]}
        onPress={() => onChange(key)}
      >
        <Txt
          look="label"
          color={key === value ? colors.text : colors.text2}
          style={styles.segmentText}
        >
          {label}
        </Txt>
      </Pressable>
    ))}
  </View>
);

const styles = StyleSheet.create({
  field: { gap: 6 },
  labels: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline" },
  label: { fontWeight: "600", color: colors.text },
  box: {
    minHeight: 46,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  boxText: { flex: 1 },
  focused: { borderColor: colors.accent },
  wrong: { borderColor: colors.danger },
  pressed: { backgroundColor: colors.surface2 },
  input: { flex: 1, minHeight: 44, padding: 0, fontSize: 16, color: colors.text },
  segments: {
    flexDirection: "row",
    padding: 3,
    borderRadius: 11,
    borderCurve: "continuous",
    backgroundColor: colors.surface3,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
  },
  segmentText: { fontWeight: "600" },
  segmentOn: { backgroundColor: colors.surface, boxShadow: "0 1px 3px rgba(16, 24, 40, 0.12)" },
});
