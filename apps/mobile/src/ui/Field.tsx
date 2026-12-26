import type { IconName } from "@moneymap/client/look/icons";
import { Children, createContext, Fragment, type ReactNode, use, useState } from "react";
import { Pressable, StyleSheet, TextInput, type TextInputProps, View } from "react-native";
import { Divider } from "./Card";
import { FormContext } from "./form";
import { Icon } from "./Icon";
import { Chooser, type Option } from "./Sheet";
import { Txt } from "./Txt";
import { card, colors, FONT } from "./theme";

const InGroupContext = createContext(false);

// Fields that belong together, on one card.
export const Fields = ({ children }: { children: ReactNode }) => (
  <InGroupContext value={true}>
    <View style={[card, styles.group]}>
      {Children.toArray(children).map((field, i) => (
        // Fields keep their own state by the keys that Children.toArray gives them.
        <Fragment key={(field as { key?: string }).key ?? i}>
          {i > 0 && <Divider inset={16} />}
          {field}
        </Fragment>
      ))}
    </View>
  </InGroupContext>
);

interface FieldProps {
  label: string;
  isOptional?: boolean;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}

const FieldLabel = ({ label, isOptional, error }: Omit<FieldProps, "children" | "hint">) => (
  <Txt look="small" color={error ? colors.danger : colors.text3}>
    {label}
    {isOptional ? " (optional)" : ""}
  </Txt>
);

const Notes = ({ hint, error }: Pick<FieldProps, "hint" | "error">) => (
  <>
    {hint && !error && <Txt look="small">{hint}</Txt>}
    {error && <Problem text={error} />}
  </>
);

// The label above something that isn't a box to type in or choose from.
export const Field = ({ label, isOptional = false, hint, error, children }: FieldProps) => (
  <View style={styles.field}>
    <FieldLabel label={label} isOptional={isOptional} error={error} />
    {children}
    <Notes hint={hint} error={error} />
  </View>
);

export function Problem({ text }: { text: string }) {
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
  // For on a card, where a white box wouldn't show.
  isTinted?: boolean;
  // Under it, such as suggestions.
  children?: ReactNode;
}

export function InputField(props: InputProps) {
  const { label, isOptional = false, hint, error, value, onChange, ...rest } = props;
  const { prefix, suffix, isTinted = false, children, ...input } = rest;
  const [isFocused, setIsFocused] = useState(false);
  const isInGroup = use(InGroupContext);
  return (
    <View
      style={[
        styles.box,
        !isInGroup && styles.alone,
        isTinted && styles.tinted,
        !isInGroup && isFocused && styles.focused,
        !isInGroup && error !== undefined && styles.wrong,
      ]}
    >
      <FieldLabel label={label} isOptional={isOptional} error={error} />
      <View style={styles.line}>
        {prefix && value !== "" && <Txt look="strong">{prefix}</Txt>}
        <TextInput
          testID={label}
          accessibilityLabel={label}
          {...input}
          style={styles.input}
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
        {suffix && <Txt look="strong">{suffix}</Txt>}
      </View>
      {children}
      <Notes hint={hint} error={error} />
    </View>
  );
}

interface BoxButtonProps extends Omit<FieldProps, "children"> {
  text: string;
  isEmpty?: boolean;
  icon?: IconName;
  // For someone who can only look.
  isDisabled?: boolean;
  isTinted?: boolean;
  onPress: () => void;
}

export const BoxButton = (props: BoxButtonProps) => {
  const {
    label,
    isOptional = false,
    hint,
    error,
    text,
    isEmpty,
    icon,
    isDisabled,
    isTinted = false,
    onPress,
  } = props;
  const isInGroup = use(InGroupContext);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${text}`}
      disabled={isDisabled}
      {...((error ?? hint) && { accessibilityHint: error ?? hint })}
      style={({ pressed }) => [
        styles.box,
        styles.button,
        !isInGroup && styles.alone,
        isTinted && styles.tinted,
        !isInGroup && error !== undefined && styles.wrong,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
    >
      <View style={styles.buttonTexts}>
        <FieldLabel label={label} isOptional={isOptional} error={error} />
        <Txt look="strong" numberOfLines={1} color={isEmpty ? colors.text3 : colors.text}>
          {text}
        </Txt>
        <Notes hint={hint} error={error} />
      </View>
      {!isDisabled && <Icon name={icon ?? "chevronDown"} size={18} color={colors.text3} />}
    </Pressable>
  );
};

interface SelectProps<K extends string | null> extends Omit<FieldProps, "children"> {
  options: readonly Option<K>[];
  value: K;
  onChange: (key: K) => void;
  // What it says, if that's not the chosen option's name.
  text?: string;
  // Whether the value is something that the person chose.
  isChosen?: boolean;
  isDisabled?: boolean;
  isTinted?: boolean;
}

export function SelectField<K extends string | null>(props: SelectProps<K>) {
  const { options, value, onChange, text, isChosen = true, ...field } = props;
  const [isOpen, setIsOpen] = useState(false);
  const chosen = text ?? options.find(({ key }) => key === value)?.label ?? "";
  return (
    <>
      <BoxButton {...field} text={chosen} isEmpty={!isChosen} onPress={() => setIsOpen(true)} />
      {isOpen && (
        <Chooser
          title={field.label}
          options={options}
          chosen={value}
          onChoose={onChange}
          onClose={() => setIsOpen(false)}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  group: { overflow: "hidden" },
  field: { gap: 6, paddingHorizontal: 4 },
  box: { minHeight: 64, justifyContent: "center", paddingHorizontal: 16, paddingVertical: 10 },
  // Its border takes up some of the padding.
  alone: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  tinted: { borderRadius: 14, borderCurve: "continuous", backgroundColor: colors.surface2 },
  focused: { borderColor: colors.accent },
  wrong: { borderColor: colors.danger },
  button: { flexDirection: "row", alignItems: "center", gap: 12 },
  buttonTexts: { flex: 1 },
  pressed: { backgroundColor: colors.surface2 },
  line: { flexDirection: "row", alignItems: "center", gap: 3 },
  input: {
    flex: 1,
    minHeight: 28,
    padding: 0,
    fontFamily: FONT,
    fontSize: 16,
    fontWeight: "600",
    color: colors.text,
  },
});
