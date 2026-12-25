import { StyleSheet, View } from "react-native";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useHouseholdState } from "./household";

// Says so while the home server can't be reached.
export function Connection() {
  const isDown = useHouseholdState((s) => s.outage !== "none");
  const unsaved = useHouseholdState((s) => s.unsaved);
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
