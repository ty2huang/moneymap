import { roomKey, roomsByPlan } from "@moneymap/client/contributions/rooms";
import type { Plan } from "@moneymap/client/data/model";
import { cad, PLANS } from "@moneymap/client/data/plans";
import { fetchRooms, type Room, type Rooms } from "@moneymap/client/data/reports";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useCanEdit, useHousehold, useReport } from "../household/household";
import { LeftOut } from "../household/LeftOut";
import { Button, IconButton, TextLink } from "../ui/Button";
import { Empty } from "../ui/Card";
import { ListPage } from "../ui/Page";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { RoomCard } from "./RoomCard";
import { RoomSheet } from "./RoomSheet";

export function RoomList() {
  const router = useRouter();
  const { people } = useHousehold();
  const canEdit = useCanEdit();
  const rooms = useReport(["rooms"], fetchRooms);
  const [help, setHelp] = useState<Plan | null>(null);
  // A room's key, because it can change while it's open.
  const [open, setOpen] = useState<string | null>(null);
  if (!rooms) {
    return (
      <ListPage>
        <Txt look="label">Adding it up…</Txt>
      </ListPage>
    );
  }
  const plans = roomsByPlan(rooms, people);
  const opened = rooms.people.find((room) => roomKey(room) === open);
  const update = ({ plan, userId }: Pick<Room, "plan" | "userId">) =>
    router.navigate({ pathname: "/room-form", params: { plan, userId } });
  if (!plans.length) {
    return (
      <ListPage>
        <Empty
          icon="gauge"
          title="No TFSAs, RRSPs or FHSAs yet"
          text="Room is kept for each person with a TFSA, an RRSP or an FHSA in this household."
        >
          {canEdit && (
            <Button
              label="Add an account"
              icon="plus"
              onPress={() =>
                router.navigate({
                  pathname: "/account-form/[id]",
                  params: { id: "new", type: "tfsa" },
                })
              }
            />
          )}
        </Empty>
        {canEdit && <SetRoom />}
      </ListPage>
    );
  }
  return (
    <ListPage>
      <LeftOut currencies={rooms.leftOut} what="Some contributions" />
      {plans.map(({ plan, list }) => (
        <View key={plan} style={styles.plan}>
          <View style={styles.header}>
            <Txt look="heading" accessibilityRole="header">
              {PLANS[plan].label}
            </Txt>
            <IconButton
              icon="info"
              label={`How ${PLANS[plan].label} room works`}
              color={colors.text3}
              onPress={() => setHelp(plan)}
            />
          </View>
          {list.map((room) => (
            <RoomCard
              key={roomKey(room)}
              room={room}
              onOpen={() => setOpen(roomKey(room))}
              onUpdate={canEdit ? () => update(room) : undefined}
            />
          ))}
        </View>
      ))}
      {canEdit && <SetRoom />}
      {help && <Help plan={help} rooms={rooms} onClose={() => setHelp(null)} />}
      {opened?.now && (
        <RoomSheet
          room={opened}
          now={opened.now}
          onUpdate={canEdit ? () => update(opened) : undefined}
          onClose={() => setOpen(null)}
        />
      )}
    </ListPage>
  );
}

// For anyone and any plan.
function SetRoom() {
  const router = useRouter();
  return (
    <View style={styles.set}>
      <TextLink label="Set someone’s room" onPress={() => router.navigate("/room-form")} />
    </View>
  );
}

function Help({ plan, rooms, onClose }: { plan: Plan; rooms: Rooms; onClose: () => void }) {
  const { label, about, help } = PLANS[plan];
  const limit = plan === "tfsa" ? rooms.tfsaLimit : null;
  return (
    <Sheet title={`How ${label} room works`} onClose={onClose}>
      <SheetBody>
        <Txt>
          {limit && `The ${limit.year} limit is ${cad(limit.amount)}. `}
          {about}
        </Txt>
        {help.map(({ title, text }) => (
          <View key={title}>
            <Txt look="strong">{title}</Txt>
            <Txt look="label">{text}</Txt>
          </View>
        ))}
      </SheetBody>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 10 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: 4,
    marginVertical: -8,
  },
  set: { alignItems: "center" },
});
