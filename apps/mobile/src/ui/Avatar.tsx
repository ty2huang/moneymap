import type { Member } from "@moneymap/client/data/model";
import { colorOf, initials } from "@moneymap/client/look/people";
import { StyleSheet, View } from "react-native";
import { Icon } from "./Icon";
import { Txt } from "./Txt";
import { colors } from "./theme";

interface Props {
  // Left out for something that isn't anyone's own.
  person?: Member | undefined;
  size?: number;
  // Where a see-through color would be too dark.
  isOnDeep?: boolean;
}

export function Avatar({ person, size = 32, isOnDeep = false }: Props) {
  const color = (person && colorOf(person)) ?? colors.text3;
  const shape = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View
      style={[styles.avatar, shape, isOnDeep && styles.onDeep]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {/* The last two digits are 15% opacity. */}
      <View style={[StyleSheet.absoluteFill, shape, { backgroundColor: `${color}26` }]} />
      {person ? (
        <Txt
          color={color}
          style={{ fontSize: size * 0.38, lineHeight: size * 0.5, fontWeight: "700" }}
          allowFontScaling={false}
        >
          {initials(person.name)}
        </Txt>
      ) : (
        <Icon name="users" size={size * 0.55} color={color} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: { alignItems: "center", justifyContent: "center" },
  onDeep: { backgroundColor: "#ffffff" },
});
