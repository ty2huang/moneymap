import type { Invite } from "@moneymap/client/cloud/invites";
import { setStringAsync } from "expo-clipboard";
import { Platform, Share, StyleSheet, View } from "react-native";
import { Button, ButtonRow, IconButton } from "../ui/Button";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";

// Android says so itself since version 13.
const saysCopied = Platform.OS === "android" && Platform.Version >= 33;

async function copy(link: string) {
  try {
    await setStringAsync(link);
    if (!saysCopied) toast("Invite link copied");
  } catch {
    toast("The link couldn’t be copied. Share it instead.", "bad");
  }
}

const share = (link: string) =>
  Share.share({ message: link }).catch(() =>
    toast("Your phone couldn’t share it. Copy it instead.", "bad"),
  );

export const InviteLink = ({ invite: { link, lastDay } }: { invite: Invite }) => (
  <View style={styles.invite}>
    <View style={styles.box}>
      <Txt selectable numberOfLines={2} style={styles.link}>
        {link}
      </Txt>
      <IconButton icon="copy" label="Copy the invite link" onPress={() => void copy(link)} />
    </View>
    <Txt look="small">Works once, until {lastDay}.</Txt>
    <ButtonRow>
      <Button label="Share" icon="external" onPress={() => void share(link)} />
    </ButtonRow>
  </View>
);

const styles = StyleSheet.create({
  invite: { gap: 10 },
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingLeft: 14,
    paddingVertical: 4,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: colors.surface3,
  },
  link: { flex: 1, minWidth: 0, fontWeight: "600" },
});
