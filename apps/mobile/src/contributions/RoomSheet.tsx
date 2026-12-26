import { factsOf, type Reason, type RoomNow } from "@moneymap/client/contributions/rooms";
import { PLANS } from "@moneymap/client/data/plans";
import type { Room } from "@moneymap/client/data/reports";
import { firstName } from "@moneymap/client/lib/words";
import { StyleSheet, View } from "react-native";
import { useHousehold, useHouseholdState } from "../household/household";
import { Button, ButtonRow } from "../ui/Button";
import { Rows } from "../ui/Card";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";

interface Props {
  room: Room;
  now: RoomNow;
  // Left out for people who can't edit.
  onUpdate: (() => void) | undefined;
  onClose: () => void;
}

// How someone's room is worked out.
export function RoomSheet({ room: { plan, userId }, now, onUpdate, onClose }: Props) {
  const { people } = useHousehold();
  const entry = useHouseholdState((s) => s.records.roomEntry.get(now.entryId));
  const person = people.find((p) => p.userId === userId);
  const { label } = PLANS[plan];
  return (
    <Sheet
      title={person ? `${firstName(person)}’s ${label} room` : `${label} room`}
      onClose={onClose}
    >
      <SheetBody>
        <Rows inset={16}>
          {factsOf(plan, now, entry).map(({ label, text, isDue, reasons }) => (
            <View key={label} style={styles.fact} accessible>
              <View style={styles.line}>
                <Txt look="strong">{label}</Txt>
                <Txt look="strong" isNumber color={isDue ? colors.warning : undefined}>
                  {text}
                </Txt>
              </View>
              {reasons.map((reason, i) => (
                // They're only ever replaced together.
                <Because key={i} reason={reason} />
              ))}
            </View>
          ))}
        </Rows>
        {onUpdate && (
          <ButtonRow>
            <Button
              label="Update room"
              icon="pencil"
              onPress={() => {
                onClose();
                onUpdate();
              }}
            />
          </ButtonRow>
        )}
      </SheetBody>
    </Sheet>
  );
}

function Because({ reason }: { reason: Reason }) {
  // The fact's own label says the same.
  if ("title" in reason) return null;
  if ("note" in reason) return <Txt look="small">{reason.note}</Txt>;
  return (
    <View style={styles.line}>
      <Txt look="small">{reason.label}</Txt>
      <Txt look="small" isNumber>
        {reason.text}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  fact: { gap: 4, paddingHorizontal: 16, paddingVertical: 12 },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
});
