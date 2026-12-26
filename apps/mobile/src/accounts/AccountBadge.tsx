import { institutionInitials } from "@moneymap/client/accounts/accountList";
import type { Account } from "@moneymap/client/data/model";
import { institutionColor } from "@moneymap/client/look/people";
import { StyleSheet, View } from "react-native";
import { PLAIN } from "../ui/hues";
import { Icon } from "../ui/Icon";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

interface Props {
  // Null is somewhere that isn't in MoneyMap.
  account: Pick<Account, "name" | "institution"> | null;
  size?: number;
}

// Stands for where the account is.
export function AccountBadge({ account, size = 40 }: Props) {
  const shape = { width: size, height: size, borderRadius: size * 0.32 };
  if (!account) {
    return (
      <View style={[styles.badge, shape, { backgroundColor: PLAIN.back }]}>
        <Icon name="external" size={size * 0.45} color={PLAIN.ink} />
      </View>
    );
  }
  const name = account.institution || account.name;
  const color = institutionColor(name) ?? colors.text3;
  const text = institutionInitials(name);
  return (
    <View
      // The last two digits are 12% opacity.
      style={[styles.badge, shape, { backgroundColor: `${color}1f` }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Txt
        color={color}
        allowFontScaling={false}
        style={[styles.text, { fontSize: size * (text.length > 2 ? 0.3 : 0.35) }]}
      >
        {text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: "center", justifyContent: "center", borderCurve: "continuous" },
  text: { fontWeight: "700" },
});
