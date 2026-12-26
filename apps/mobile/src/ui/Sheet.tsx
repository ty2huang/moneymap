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
import { IconButton } from "./Button";
import { Icon } from "./Icon";
import { sheetIsOpen } from "./inUse";
import { Txt } from "./Txt";
import { colors } from "./theme";
import { Toasts } from "./toast";

// Without it, an input with autoFocus has the focus on Android, but the keyboard stays closed.
const SheetKeyboard = Platform.OS === "android" ? requireNativeView("SheetKeyboard") : null;

interface SheetProps {
  title: string;
  // Keeps it open.
  isBusy?: boolean;
  // For the phone's own back button, which otherwise closes it.
  onBack?: (() => void) | undefined;
  onClose: () => void;
  children: ReactNode;
}

// Comes up from the bottom, over what's on screen.
export function Sheet({ title, isBusy = false, onBack, onClose, children }: SheetProps) {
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
          <View style={styles.header}>
            <Txt look="heading" style={styles.title} numberOfLines={2} accessibilityRole="header">
              {title}
            </Txt>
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
  icon?: IconName;
  // Options after each other with the same one are under its name.
  group?: string;
  // The option above that it's a part of.
  under?: string;
}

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
    `${x.label} ${x.under ?? ""} ${x.group ?? ""}`.toLowerCase().includes(text),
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
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: option.key === chosen }}
              style={({ pressed }) => [
                styles.option,
                option.under && !text && styles.sub,
                pressed && styles.pressed,
              ]}
              onPress={() => {
                onClose();
                onChoose(option.key);
              }}
            >
              {option.icon && <Icon name={option.icon} />}
              <View style={styles.optionText}>
                <Txt>{option.label}</Txt>
                {option.under && text && <Txt look="small">{option.under}</Txt>}
              </View>
              {option.key === chosen && <Icon name="check" color={colors.accent} />}
            </Pressable>
          </Fragment>
        ))}
        {!shown.length && <Txt style={styles.none}>Nothing matches.</Txt>}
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
  actions: readonly Action[];
  onClose: () => void;
}

export const Actions = ({ title, actions, onClose }: ActionsProps) => (
  <Sheet title={title} onClose={onClose}>
    <ScrollView contentContainerStyle={styles.options}>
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
          <Txt color={isDanger ? colors.danger : colors.text}>{label}</Txt>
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
    <Icon name="search" size={18} color={colors.text3} />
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
  screen: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(16, 24, 40, 0.45)" },
  sheet: {
    flexShrink: 1,
    backgroundColor: colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderCurve: "continuous",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 20,
    paddingRight: 10,
    paddingTop: 12,
    paddingBottom: 6,
  },
  title: { flex: 1 },
  body: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 14 },
  search: { marginHorizontal: 16, marginBottom: 6 },
  options: { paddingBottom: 16 },
  group: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 4, fontWeight: "600" },
  option: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingVertical: 8,
  },
  sub: { paddingLeft: 54 },
  optionText: { flex: 1 },
  pressed: { backgroundColor: colors.surface3 },
  none: { padding: 20, textAlign: "center", color: colors.text3 },
  searchBox: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 12,
    paddingRight: 2,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    borderCurve: "continuous",
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, minHeight: 42, padding: 0, fontSize: 15, color: colors.text },
});
