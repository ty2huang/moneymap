import { StyleSheet, View } from "react-native";
import { TextLink } from "../ui/Button";
import { Txt } from "../ui/Txt";

interface Props {
  // What isn't there, such as "transactions".
  what: string;
  onClear: () => void;
}

// For a list whose filters leave nothing.
export const NothingFound = ({ what, onClear }: Props) => (
  <View style={styles.nothing}>
    <Txt look="label">No {what} match your filters.</Txt>
    <TextLink label="Clear filters" onPress={onClear} />
  </View>
);

const styles = StyleSheet.create({
  nothing: { paddingVertical: 28, alignItems: "center", gap: 10 },
});
