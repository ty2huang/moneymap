import { type ReactNode, useRef, useState } from "react";
import {
  type HostInstance,
  KeyboardAvoidingView,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useHousehold, useHouseholdState } from "../household/household";
import { Button, ButtonRow, IconButton } from "./Button";
import { confirmEdit } from "./confirm";
import { FormContext, revealer } from "./form";
import { Txt } from "./Txt";
import { colors, GAP } from "./theme";

const FOOTER_SPACE = 12;

interface Props {
  title: string;
  // Left out for someone who can only look.
  submitLabel?: string | undefined;
  // Whether that closes the page.
  onSubmit?: () => boolean;
  onClose: () => void;
  // For a button that asks first. Going ahead has to close the page.
  deletion?: { title: string; text: string; onConfirm: () => void } | undefined;
  // Above the button, so it stays in sight.
  summary?: ReactNode;
  children: ReactNode;
}

export function FormPage(props: Props) {
  const { title, submitLabel, onSubmit, onClose, deletion, summary, children } = props;
  const { client } = useHousehold();
  const epoch = useHouseholdState((s) => s.epoch);
  const [opened] = useState(epoch);
  const stale = opened !== epoch;
  const canSubmit = () => client.epoch === opened && client.store.getState().status === "live";
  const isLive = useHouseholdState((s) => s.status === "live");
  const { top, bottom } = useSafeAreaInsets();
  const footerSpace = Math.max(bottom, FOOTER_SPACE);
  const scroll = useRef<ScrollViewInstance>(null);
  const content = useRef<HostInstance>(null);
  const [attempt, setAttempt] = useState(0);
  const [reveal] = useState(() => revealer(scroll, content));
  // The page is still there for a moment after it's closed, when a second tap would save again or close the page below.
  const isClosed = useRef(false);
  const submit = () => {
    if (isClosed.current || !onSubmit || !canSubmit()) return;
    setAttempt((n) => n + 1);
    isClosed.current = onSubmit();
  };
  const closeWith = (how: () => void) => {
    if (isClosed.current) return;
    isClosed.current = true;
    how();
  };
  return (
    <KeyboardAvoidingView
      behavior="padding"
      // The room for the phone's own bar at the bottom isn't needed while the keyboard covers that.
      keyboardVerticalOffset={FOOTER_SPACE - footerSpace}
      style={styles.page}
    >
      <View style={[styles.header, { paddingTop: top + 6 }]}>
        <IconButton icon="x" label="Close" onPress={() => closeWith(onClose)} />
        <Txt look="subtitle" style={styles.title} accessibilityRole="header" numberOfLines={1}>
          {title}
        </Txt>
      </View>
      <ScrollView ref={scroll} keyboardShouldPersistTaps="handled">
        <View ref={content} style={styles.content}>
          {stale ? (
            <Txt>The database changed. Close and reopen this form to use the latest records.</Txt>
          ) : (
            <FormContext value={{ attempt, reveal }}>{children}</FormContext>
          )}
          {isLive && !stale && deletion && (
            <ButtonRow>
              <Button
                label="Delete"
                look="danger"
                icon="trash"
                onPress={() =>
                  confirmEdit(client, {
                    ...deletion,
                    action: "Delete",
                    isDanger: true,
                    onConfirm: () => closeWith(deletion.onConfirm),
                  })
                }
              />
            </ButtonRow>
          )}
        </View>
      </ScrollView>
      {submitLabel && !stale && (
        <View style={[styles.footer, { paddingBottom: footerSpace }]}>
          {summary}
          <ButtonRow>
            <Button
              testID="submit"
              label={isLive ? submitLabel : "Reconnecting…"}
              isDisabled={!isLive}
              onPress={submit}
            />
          </ButtonRow>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

interface NothingProps {
  title: string;
  text: string;
  onClose: () => void;
}

// In place of a form that can't be used.
export const NothingToEdit = ({ title, text, onClose }: NothingProps) => (
  <FormPage title={title} onClose={onClose}>
    <Txt>{text}</Txt>
  </FormPage>
);

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  title: { flex: 1 },
  content: { padding: GAP, paddingBottom: 32, gap: GAP },
  footer: {
    gap: 12,
    paddingHorizontal: GAP,
    paddingTop: 10,
    backgroundColor: colors.background,
  },
});
