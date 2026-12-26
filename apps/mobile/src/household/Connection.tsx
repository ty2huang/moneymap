import { use } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { type Household, HouseholdContext } from "./household";

// Says so while the home server can't be reached.
export function Connection() {
  const household = use(HouseholdContext);
  return household && <Bar client={household.client} />;
}

function Bar({ client }: Pick<Household, "client">) {
  const isDown = useStore(client.store, (s) => s.outage !== "none");
  const unsaved = useStore(client.store, (s) => s.unsaved);
  if (!isDown) return null;
  const changes = `${unsaved} change${unsaved === 1 ? "" : "s"}`;
  return (
    <View style={styles.bar}>
      <Txt look="small" color={colors.warning} accessibilityLiveRegion="polite">
        {unsaved ? `Reconnecting. ${changes} not saved yet` : "Reconnecting…"}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingVertical: 6, alignItems: "center", backgroundColor: colors.warningSoft },
});
