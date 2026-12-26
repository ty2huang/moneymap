import type { IconName } from "@moneymap/client/look/icons";
import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand } from "./Brand";
import { Contours } from "./Contours";
import { Icon } from "./Icon";
import { onPhoneBack } from "./phoneBack";
import { Txt } from "./Txt";
import { colors } from "./theme";

const HILLS = [
  { x: 320, y: 30, rings: 8, innermost: 14, gap: 20, seed: 0.4 },
  { x: 30, y: 190, rings: 6, innermost: 18, gap: 24, seed: 2.1 },
];

interface Props {
  icon?: IconName;
  // Something is wrong, or missing.
  isOff?: boolean;
  title: string;
  text?: string;
  children?: ReactNode;
  // At the bottom.
  footer?: ReactNode;
  // For the phone's own back button, which otherwise closes the app.
  onBack?: (() => void) | undefined;
}

// A page for when no household is open.
export function Outside(props: Props) {
  const { icon, isOff = false, title, text, children, footer, onBack } = props;
  const { top, bottom } = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      ref={onBack && onPhoneBack(onBack)}
      behavior="padding"
      style={styles.screen}
    >
      <StatusBar style="light" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.content, { paddingBottom: bottom + 20 }]}
      >
        <View>
          <View style={[styles.map, { paddingTop: top + 24 }]}>
            <Contours width={390} height={190} hills={HILLS} />
            <Brand />
          </View>
          {icon && (
            <View style={[styles.icon, isOff && styles.iconOff]}>
              <Icon name={icon} size={28} color={isOff ? "#ffffff" : colors.deep} />
            </View>
          )}
        </View>
        <View style={[styles.page, !icon && styles.pageAlone]}>
          <Txt look="title" accessibilityRole="header" accessibilityLiveRegion="polite">
            {title}
          </Txt>
          {Boolean(text) && (
            <Txt color={colors.text2} style={styles.text}>
              {text}
            </Txt>
          )}
          {children && <View style={styles.children}>{children}</View>}
        </View>
        {footer && <View style={styles.footer}>{footer}</View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1 },
  map: {
    minHeight: 190,
    paddingHorizontal: 20,
    overflow: "hidden",
    backgroundColor: colors.deep,
  },
  icon: {
    position: "absolute",
    left: 20,
    bottom: -30,
    width: 60,
    height: 60,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 3,
    borderColor: colors.background,
    borderRadius: 20,
    borderCurve: "continuous",
    backgroundColor: colors.trail,
  },
  iconOff: { backgroundColor: "#5a7b75" },
  page: {
    flexGrow: 1,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 46,
    gap: 8,
  },
  pageAlone: { paddingTop: 26 },
  text: { fontSize: 16, lineHeight: 23 },
  children: { marginTop: 14, gap: 14 },
  footer: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
    paddingHorizontal: 20,
    paddingTop: 24,
    gap: 6,
  },
});
