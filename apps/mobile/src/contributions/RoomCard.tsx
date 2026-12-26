import {
  contributed,
  factsOf,
  overText,
  placesOf,
  toneOf,
  usedShare,
} from "@moneymap/client/contributions/rooms";
import { cad, PLANS } from "@moneymap/client/data/plans";
import type { Room } from "@moneymap/client/data/reports";
import { Pressable, StyleSheet, View } from "react-native";
import { useHousehold, useHouseholdState } from "../household/household";
import { Avatar } from "../ui/Avatar";
import { Bar } from "../ui/Bar";
import { Button, ButtonRow } from "../ui/Button";
import { Txt } from "../ui/Txt";
import { card, colors } from "../ui/theme";

const TONES = { fine: undefined, warn: colors.warning, over: colors.danger };
const BARS = { fine: colors.accent, warn: colors.out, over: colors.danger };

interface Props {
  room: Room;
  // To see how it's worked out.
  onOpen: () => void;
  // Left out for people who can't edit.
  onUpdate: (() => void) | undefined;
}

export function RoomCard({ room, onOpen, onUpdate }: Props) {
  const { people } = useHousehold();
  const accounts = useHouseholdState((s) => s.records.account);
  const { plan, userId, now } = room;
  const entry = useHouseholdState((s) => (now ? s.records.roomEntry.get(now.entryId) : undefined));
  const person = people.find((p) => p.userId === userId);
  const name = person?.name ?? "Former member";
  const places = placesOf(room, accounts.values()).join(", ");
  if (!now) {
    return (
      <View style={[card, styles.card]}>
        <View style={styles.top}>
          <Avatar person={person} size={40} />
          <View style={styles.who}>
            <Txt look="strong">{name}</Txt>
            <Txt look="small">{places || `No ${PLANS[plan].label} in MoneyMap`}</Txt>
          </View>
          {!onUpdate && <Txt look="label">Not set</Txt>}
        </View>
        {onUpdate && (
          <ButtonRow>
            <Button label={`Set ${PLANS[plan].label} room`} look="soft" onPress={onUpdate} />
          </ButtonRow>
        )}
      </View>
    );
  }
  const tone = toneOf(now);
  const over = overText(plan, now);
  // The line under the name says the first two.
  const [, , ...facts] = factsOf(plan, now, entry);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Shows how it’s worked out"
      style={({ pressed }) => [card, styles.card, pressed && styles.pressed]}
      onPress={onOpen}
    >
      <View style={styles.top}>
        <Avatar person={person} size={40} />
        <View style={styles.who}>
          <Txt look="strong">{name}</Txt>
          <Txt look="small" isNumber>
            Used {cad(contributed(now))} of {cad(now.start)}
          </Txt>
        </View>
        <View style={styles.left}>
          <Txt look="subtitle" isNumber color={TONES[tone]} numberOfLines={1} style={styles.amount}>
            {cad(Math.abs(now.left))}
          </Txt>
          <Txt look="small" color={TONES[tone]}>
            {now.left < 0 ? "over" : "left"}
          </Txt>
        </View>
      </View>
      <Bar share={usedShare(now)} color={BARS[tone]} height={10} />
      {over && (
        <Txt look="small" color={TONES[tone]}>
          {over}
        </Txt>
      )}
      {facts.length > 0 && (
        <View style={styles.facts}>
          {facts.map(({ label, text, isDue }) => (
            <View key={label} style={styles.fact}>
              <Txt look="small">{label}</Txt>
              <Txt isNumber color={isDue ? colors.warning : undefined} style={styles.factText}>
                {text}
              </Txt>
            </View>
          ))}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { padding: 16, gap: 14 },
  pressed: { backgroundColor: colors.surface2 },
  top: { flexDirection: "row", alignItems: "center", gap: 12 },
  who: { flex: 1 },
  left: { alignItems: "flex-end" },
  amount: { fontSize: 23, lineHeight: 28 },
  facts: { flexDirection: "row", flexWrap: "wrap", rowGap: 10 },
  fact: { width: "50%", paddingRight: 8 },
  factText: { fontWeight: "600" },
});
