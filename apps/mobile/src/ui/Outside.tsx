import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Brand } from "./Brand";
import { Icon } from "./Icon";
import { onPhoneBack } from "./phoneBack";
import { Txt } from "./Txt";
import { card, colors } from "./theme";

interface Props {
  icon?: IconName;
  // Something is wrong, or missing.
  isOff?: boolean;
  title: string;
  text?: string;
  children?: ReactNode;
  // Under the card.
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
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.content,
          { paddingTop: top + 24, paddingBottom: bottom + 24 },
        ]}
      >
        <Brand />
        <View style={[card, styles.card]}>
          {icon && (
            <View style={[styles.icon, isOff && styles.iconOff]}>
              <Icon name={icon} size={24} color={isOff ? colors.text3 : colors.accent} />
            </View>
          )}
          <Txt look="heading" accessibilityRole="header" accessibilityLiveRegion="polite">
            {title}
          </Txt>
          {Boolean(text) && <Txt color={colors.text2}>{text}</Txt>}
          {children && <View style={styles.children}>{children}</View>}
        </View>
        {footer && <View style={styles.footer}>{footer}</View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    gap: 24,
    paddingHorizontal: 20,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  card: { padding: 22, gap: 8 },
  icon: {
    width: 50,
    height: 50,
    marginBottom: 6,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: colors.accentSoft,
  },
  iconOff: { backgroundColor: colors.surface3 },
  children: { marginTop: 10, gap: 14 },
  footer: { gap: 10 },
});
