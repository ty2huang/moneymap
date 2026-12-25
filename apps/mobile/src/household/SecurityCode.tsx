import { securityCode } from "@moneymap/client/channel/securityCode";
import { Platform, StyleSheet } from "react-native";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

export const SecurityCode = ({ serverKey }: { serverKey: Uint8Array }) => (
  <Txt selectable style={styles.code}>
    {securityCode(serverKey)}
  </Txt>
);

const styles = StyleSheet.create({
  code: {
    padding: 14,
    borderRadius: 10,
    backgroundColor: colors.surface3,
    fontFamily: Platform.select({ ios: "Menlo", default: "monospace" }),
    fontSize: 16,
    lineHeight: 26,
    textAlign: "center",
  },
});
