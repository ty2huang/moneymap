import type { IconName } from "@moneymap/client/look/icons";
import { type Href, useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { useHouseholdState } from "../household/household";
import { Rows, Tile } from "../ui/Card";
import { AMBER, BLUE, GREEN, type Hue, PURPLE } from "../ui/hues";
import { Chevron, Row } from "../ui/Row";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { card, colors } from "../ui/theme";

interface Choice {
  label: string;
  icon: IconName;
  hue: Hue;
  href: Href;
}

const CHOICES: Choice[] = [
  {
    label: "Expense",
    icon: "receipt",
    hue: AMBER,
    href: { pathname: "/transaction-form/[id]", params: { id: "new", type: "expense" } },
  },
  {
    label: "Income",
    icon: "arrowDown",
    hue: GREEN,
    href: { pathname: "/transaction-form/[id]", params: { id: "new", type: "income" } },
  },
  { label: "Transfer", icon: "transfer", hue: BLUE, href: "/transfer-form/new" },
  { label: "Trade", icon: "trending", hue: PURPLE, href: "/trade-form/new" },
];

export function QuickAdd({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const hasAccounts = useHouseholdState((s) => s.records.account.size > 0);
  const open = (href: Href) => {
    onClose();
    router.navigate(href);
  };
  return (
    <Sheet title="What do you want to add?" onClose={onClose}>
      <SheetBody>
        {hasAccounts && (
          <View style={styles.choices}>
            {CHOICES.map(({ label, icon, hue, href }) => (
              <Pressable
                key={label}
                accessibilityRole="button"
                style={({ pressed }) => [card, styles.choice, pressed && styles.pressed]}
                onPress={() => open(href)}
              >
                <Tile icon={icon} hue={hue} />
                <Txt look="strong">{label}</Txt>
              </Pressable>
            ))}
          </View>
        )}
        <Rows>
          <Row
            image={<Tile icon="wallet" />}
            title="Account"
            after={<Chevron />}
            onPress={() => open("/account-form/new")}
          />
          <Row
            image={<Tile icon="home" />}
            title="Asset"
            text="A home, a vehicle, jewelry…"
            after={<Chevron />}
            onPress={() => open("/asset-form/new")}
          />
        </Rows>
      </SheetBody>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  choices: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  choice: {
    flexBasis: "40%",
    flexGrow: 1,
    minHeight: 92,
    justifyContent: "space-between",
    gap: 10,
    padding: 14,
  },
  pressed: { backgroundColor: colors.surface3 },
});
