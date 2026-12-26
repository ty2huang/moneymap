import { StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { card, colors } from "./theme";

// Something to know about what's below it.
export const Notice = ({ text }: { text: string }) => (
  <View style={[card, styles.notice]} accessible>
    <Icon name="info" size={18} color={colors.text3} />
    <Txt look="label" style={styles.text}>
      {text}
    </Txt>
  </View>
);

const styles = StyleSheet.create({
  notice: { flexDirection: "row", gap: 10, paddingHorizontal: 16, paddingVertical: 12 },
  text: { flex: 1 },
});
