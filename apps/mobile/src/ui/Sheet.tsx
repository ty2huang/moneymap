import type { IconName } from "@moneymap/client/look/icons";
import { requireNativeView } from "expo";
import { Fragment, type ReactNode, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { IconButton, TextLink } from "./Button";
import { Icon } from "./Icon";
import { sheetIsOpen } from "./inUse";
import { Txt } from "./Txt";
import { colors, FONT, GAP } from "./theme";
import { Toasts } from "./toast";

// Without it, an input with autoFocus has the focus on Android, but the keyboard stays closed.
const SheetKeyboard = Platform.OS === "android" ? requireNativeView("SheetKeyboard") : null;

interface SheetProps {
  title: string;
  // Beside the title.
  action?: ReactNode;
  // Keeps it open.
  isBusy?: boolean;
  // For the phone's own back button, which otherwise closes it.
  onBack?: (() => void) | undefined;
  onClose: () => void;
  children: ReactNode;
}

// Comes up from the bottom, over what's on screen.
export function Sheet(props: SheetProps) {
  const { title, action, isBusy = false, onBack, onClose, children } = props;
  const { bottom, top } = useSafeAreaInsets();
  const unlessBusy = (go: () => void) => () => {
    if (!isBusy) go();
  };
  const close = unlessBusy(onClose);
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={unlessBusy(onBack ?? onClose)}
    >
      <KeyboardAvoidingView
        ref={sheetIsOpen}
        behavior="padding"
        // The keyboard covers the phone's own bar, which the sheet leaves room for.
        keyboardVerticalOffset={-bottom}
        style={[styles.screen, { paddingTop: top + 40 }]}
      >
        <Pressable style={StyleSheet.absoluteFill} accessible={false} onPress={close} />
        <View style={[styles.sheet, { paddingBottom: bottom }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <Txt look="subtitle" style={styles.title} numberOfLines={2} accessibilityRole="header">
              {title}
            </Txt>
            {action}
            <IconButton icon="x" label="Close" isDisabled={isBusy} onPress={close} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
      {SheetKeyboard && <SheetKeyboard />}
      {/* Android puts this over the app's other windows, so the toasts in those are hidden. */}
      {Platform.OS === "android" && <Toasts />}
    </Modal>
  );
}

// For a sheet with text, fields and buttons.
export const SheetBody = ({ children }: { children: ReactNode }) => (
  <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
    {children}
  </ScrollView>
);

export interface Option<K extends string | null = string> {
  key: K;
  label: string;
  // Says more about it.
  text?: string;
  image?: ReactNode;
  // Options after each other with the same one are under its name.
  group?: string;
  // The option above that it's a part of.
  under?: string;
}

interface OptionRowProps<K extends string | null> {
  option: Option<K>;
  isChosen: boolean;
  // While the option that it's a part of isn't above it.
  isAlone?: boolean;
  onPress: () => void;
}

export const OptionRow = <K extends string | null>(props: OptionRowProps<K>) => {
  const { option, isChosen, isAlone = false, onPress } = props;
  const { label, text, image, under } = option;
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: isChosen }}
      style={({ pressed }) => [
        styles.option,
        under && !isAlone && styles.sub,
        pressed && styles.pressed,
      ]}
      onPress={onPress}
    >
      {image}
      <View style={styles.optionText}>
        <Txt style={styles.optionLabel}>{label}</Txt>
        {under && isAlone && <Txt look="small">{under}</Txt>}
        {text && <Txt look="small">{text}</Txt>}
      </View>
      {isChosen && <Icon name="check" color={colors.accent} />}
    </Pressable>
  );
};

const SEARCH_FROM = 12;

interface ChooserProps<K extends string | null> {
  title: string;
  options: readonly Option<K>[];
  chosen: K;
  onChoose: (key: K) => void;
  onClose: () => void;
}

export function Chooser<K extends string | null>(props: ChooserProps<K>) {
  const { title, options, chosen, onChoose, onClose } = props;
  const [q, setQ] = useState("");
  const text = q.trim().toLowerCase();
  const shown = options.filter((x) =>
    `${x.label} ${x.under ?? ""} ${x.text ?? ""} ${x.group ?? ""}`.toLowerCase().includes(text),
  );
  return (
    <Sheet title={title} onClose={onClose}>
      {/* Others can remove options while someone searches. */}
      {(options.length > SEARCH_FROM || q !== "") && (
        <SearchBox label="Search" value={q} onChange={setQ} style={styles.search} />
      )}
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.options}>
        {shown.map((option, i) => (
          <Fragment key={option.key}>
            {option.group && option.group !== shown[i - 1]?.group && (
              <Txt look="small" style={styles.group}>
                {option.group}
              </Txt>
            )}
            <OptionRow
              option={option}
              isChosen={option.key === chosen}
              isAlone={text !== ""}
              onPress={() => {
                onClose();
                onChoose(option.key);
              }}
            />
          </Fragment>
        ))}
        {!shown.length && <Txt style={styles.none}>Nothing matches.</Txt>}
      </ScrollView>
    </Sheet>
  );
}

interface MultiProps {
  title: string;
  options: readonly Option[];
  chosen: readonly string[];
  onChange: (chosen: string[]) => void;
  onClose: () => void;
}

// What's behind it changes along with each option.
export function MultiChooser({ title, options, chosen, onChange, onClose }: MultiProps) {
  const isAll = chosen.length === options.length;
  return (
    <Sheet
      title={title}
      onClose={onClose}
      action={
        <TextLink
          label={isAll ? "Select none" : "Select all"}
          onPress={() => onChange(isAll ? [] : options.map(({ key }) => key))}
        />
      }
    >
      <ScrollView contentContainerStyle={styles.options}>
        {options.map(({ key, label, group, image }, i) => {
          const isOn = chosen.includes(key);
          return (
            <Fragment key={key}>
              {group && group !== options[i - 1]?.group && (
                <Txt look="small" style={styles.group}>
                  {group}
                </Txt>
              )}
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: isOn }}
                style={({ pressed }) => [styles.option, pressed && styles.pressed]}
                onPress={() => onChange(isOn ? chosen.filter((x) => x !== key) : [...chosen, key])}
              >
                {image}
                <Txt style={[styles.optionText, styles.optionLabel]}>{label}</Txt>
                <View style={[styles.box, isOn && styles.boxOn]}>
                  {isOn && <Icon name="check" size={16} color="#ffffff" />}
                </View>
              </Pressable>
            </Fragment>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

export interface Action {
  label: string;
  icon: IconName;
  isDanger?: boolean;
  onPress: () => void;
}

interface ActionsProps {
  title: string;
  text?: string;
  actions: readonly Action[];
  onClose: () => void;
}

export const Actions = ({ title, text, actions, onClose }: ActionsProps) => (
  <Sheet title={title} onClose={onClose}>
    <ScrollView contentContainerStyle={styles.options}>
      {text && (
        <Txt look="label" style={styles.about}>
          {text}
        </Txt>
      )}
      {actions.map(({ label, icon, isDanger, onPress }) => (
        <Pressable
          key={label}
          accessibilityRole="button"
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          onPress={() => {
            onClose();
            onPress();
          }}
        >
          <Icon name={icon} color={isDanger ? colors.danger : colors.text2} />
          <Txt color={isDanger ? colors.danger : colors.text} style={styles.optionLabel}>
            {label}
          </Txt>
        </Pressable>
      ))}
    </ScrollView>
  </Sheet>
);

interface SearchProps {
  label: string;
  value: string;
  onChange: (text: string) => void;
  style?: object;
}

export const SearchBox = ({ label, value, onChange, style }: SearchProps) => (
  <View style={[styles.searchBox, style]}>
    <Icon name="search" size={20} color={colors.text3} />
    <TextInput
      style={styles.searchInput}
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColor={colors.text3}
      autoCorrect={false}
      autoCapitalize="none"
      returnKeyType="search"
      value={value}
      onChangeText={onChange}
    />
    {value !== "" && (
      <IconButton
        icon="x"
        label="Clear the search"
        color={colors.text3}
        onPress={() => onChange("")}
      />
    )}
  </View>
);

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: "flex-end", backgroundColor: colors.backdrop },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.background,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderCurve: "continuous",
  },
  handle: {
    alignSelf: "center",
    width: 36,
    height: 4,
    marginTop: 10,
    borderRadius: 2,
    backgroundColor: "#b9c5c1",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 20,
    paddingRight: 8,
    paddingTop: 6,
    paddingBottom: 6,
  },
  title: { flex: 1 },
  body: { paddingHorizontal: GAP, paddingTop: 2, paddingBottom: 20, gap: 14 },
  search: { marginHorizontal: GAP, marginBottom: 6 },
  options: { paddingBottom: 16 },
  about: { paddingHorizontal: 20, paddingBottom: 8 },
  group: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4, fontWeight: "600" },
  option: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 7,
  },
  sub: { paddingLeft: 66 },
  optionText: { flex: 1 },
  optionLabel: { fontSize: 16, lineHeight: 22, fontWeight: "500" },
  box: {
    width: 24,
    height: 24,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: "#8b9a95",
    borderRadius: 7,
  },
  boxOn: { borderColor: colors.accent, backgroundColor: colors.accent },
  pressed: { backgroundColor: colors.surface3 },
  none: { padding: 20, textAlign: "center", color: colors.text3 },
  searchBox: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 14,
    paddingRight: 2,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  searchInput: {
    flex: 1,
    minHeight: 44,
    padding: 0,
    fontFamily: FONT,
    fontSize: 16,
    color: colors.text,
  },
});
