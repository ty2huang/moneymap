import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { AccessibilityInfo, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import { createStore, useStore } from "zustand";
import { Icon } from "./Icon";
import { Txt } from "./Txt";

type Tone = "good" | "info" | "bad";
interface Toast {
  id: number;
  text: string;
  tone: Tone;
}

const SHOWN_MS: Record<Tone, number> = { good: 3200, info: 5000, bad: 6000 };
const ICONS: Record<Tone, IconName> = { good: "check", info: "info", bad: "alert" };
const INKS: Record<Tone, string> = { good: "#7ee2b8", info: "#b9c5c1", bad: "#fda29b" };

const store = createStore<{ toasts: Toast[] }>(() => ({ toasts: [] }));
let lastId = 0;

const remove = (id: number) =>
  store.setState(({ toasts }) => ({ toasts: toasts.filter((t) => t.id !== id) }));

export function toast(text: string, tone: Tone = "good") {
  const id = ++lastId;
  store.setState(({ toasts }) => ({
    toasts: [...toasts.filter((t) => t.text !== text), { id, text, tone }],
  }));
  AccessibilityInfo.announceForAccessibility(text);
  setTimeout(() => remove(id), SHOWN_MS[tone]);
}

export const clearToasts = () => store.setState({ toasts: [] });

export function Toasts() {
  const toasts = useStore(store, (s) => s.toasts);
  const { top } = useSafeAreaInsets();
  if (!toasts.length) return null;
  return (
    <OnTop>
      <View style={[styles.place, { top: top + 8 }]} pointerEvents="box-none">
        {toasts.map(({ id, text, tone }) => (
          <Pressable key={id} style={styles.toast} onPress={() => remove(id)}>
            <Icon name={ICONS[tone]} size={18} color={INKS[tone]} />
            <Txt look="label" color="#ffffff" style={styles.text}>
              {text}
            </Txt>
          </Pressable>
        ))}
      </View>
    </OnTop>
  );
}

// iOS shows forms and sheets above everything else in the app.
const OnTop = ({ children }: { children: ReactNode }) =>
  Platform.OS === "ios" ? (
    <FullWindowOverlay unstable_accessibilityContainerViewIsModal={false}>
      {children}
    </FullWindowOverlay>
  ) : (
    children
  );

const styles = StyleSheet.create({
  place: { position: "absolute", left: 16, right: 16, gap: 8, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    maxWidth: 420,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    borderCurve: "continuous",
    backgroundColor: "#12302b",
    boxShadow: "0 8px 24px rgba(8, 28, 25, 0.3)",
  },
  text: { flexShrink: 1 },
});
