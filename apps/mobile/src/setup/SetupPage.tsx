import { ROLES } from "@moneymap/client/cloud/roles";
import { canChooseSuggestion } from "@moneymap/client/preferences/categorySuggestion";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { useBackupsFail } from "../backups/useBackupsFail";
import { useHouseholdDetails } from "../cloud/householdDetails";
import { useLinked } from "../cloud/useDevices";
import { APP_VERSION } from "../device/build";
import { Households, useHouseholdChoices } from "../household/Households";
import { useHousehold, useHouseholdState } from "../household/household";
import { useShownAs } from "../household/page";
import { SecurityCode } from "../household/SecurityCode";
import { Avatar } from "../ui/Avatar";
import { Card, Rows, Tile } from "../ui/Card";
import { Contours } from "../ui/Contours";
import { Page } from "../ui/Page";
import { Pill } from "../ui/Pill";
import { Chevron, Row } from "../ui/Row";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { card, colors } from "../ui/theme";

const HILLS = [{ x: 320, y: 20, rings: 8, innermost: 14, gap: 20, seed: 0.4 }];
const MOST_FACES = 5;

export function SetupPage() {
  useShownAs(null);
  const router = useRouter();
  const { id, client, signOut, user, me } = useHousehold();
  const joining = useHouseholdDetails(id).data?.joinRequests.length ?? 0;
  const waiting = useLinked().linked.approvals.length;
  const canSuggest = useHouseholdState(canChooseSuggestion);
  const backupsFail = useBackupsFail();
  const [isChecking, setIsChecking] = useState(false);
  const { serverKey } = client;
  return (
    <Page title="Setup">
      <Card>
        <Row
          image={<Avatar person={me} size={52} />}
          title={me.name}
          text={user.email}
          after={<Pill parts={[ROLES[me.role]]} tone="accent" />}
          style={styles.me}
        />
      </Card>
      <HouseholdCard />
      <Rows>
        <Row
          image={<Tile icon="users" />}
          title="Household"
          text="Members, invites, server"
          after={
            <>
              {joining > 0 && <Pill parts={[`${joining} waiting`]} tone="warning" />}
              <Chevron />
            </>
          }
          onPress={() => router.navigate("/household")}
        >
          {backupsFail && <Pill parts={["Backups aren’t working"]} tone="warning" />}
        </Row>
        <Row
          image={<Tile icon="tag" />}
          title="Categories"
          after={<Chevron />}
          onPress={() => router.navigate("/categories")}
        />
        <Row
          image={<Tile icon="calendar" />}
          title="Preferences"
          text={canSuggest ? "Start date and suggested category" : "Start date"}
          after={<Chevron />}
          onPress={() => router.navigate("/preferences")}
        />
      </Rows>
      <Rows>
        <Row
          image={<Tile icon="phone" />}
          title="Your devices"
          text="Approve or remove a device"
          after={
            <>
              {waiting > 0 && <Pill parts={[`${waiting} waiting`]} tone="warning" />}
              <Chevron />
            </>
          }
          onPress={() => router.navigate("/devices")}
        />
        {serverKey && (
          <Row
            image={<Tile icon="shield" />}
            title="Check your connection"
            after={<Chevron />}
            onPress={() => setIsChecking(true)}
          />
        )}
        <Row image={<Tile icon="logout" />} title="Sign out" onPress={signOut} />
      </Rows>
      <Txt look="small" style={styles.version}>
        MoneyMap {APP_VERSION}
      </Txt>
      {isChecking && serverKey && (
        <Sheet title="Check your connection" onClose={() => setIsChecking(false)}>
          <SheetBody>
            <Txt look="label">
              Your records are encrypted between this phone and your household’s computer. To be
              sure it’s the right one, open MoneyMap Server on it and find its security code. It
              should be this one:
            </Txt>
            <SecurityCode serverKey={serverKey} />
          </SheetBody>
        </Sheet>
      )}
    </Page>
  );
}

function HouseholdCard() {
  const { client, name, people, computer } = useHousehold();
  const { hasOthers } = useHouseholdChoices();
  const isDown = useStore(client.store, (s) => s.outage !== "none");
  const [isChoosing, setIsChoosing] = useState(false);
  const members = people.filter(({ hasLeft }) => !hasLeft);
  return (
    <View style={[card, styles.household]}>
      <Contours width={358} height={150} hills={HILLS} />
      <View accessible>
        <Txt look="subtitle" color="#ffffff">
          {name}
        </Txt>
        <View style={styles.computer}>
          <View style={[styles.dot, isDown && styles.dotOff]} />
          <Txt color={colors.onDeep} numberOfLines={2} style={styles.computerText}>
            {isDown ? `Can’t reach ${computer}` : `Connected to ${computer}`}
          </Txt>
        </View>
      </View>
      <View style={styles.bottom}>
        <View
          style={styles.faces}
          accessible
          accessibilityLabel={`Members: ${members.map((person) => person.name).join(", ")}`}
        >
          {members.slice(0, MOST_FACES).map((person) => (
            <View key={person.userId} style={styles.face}>
              <Avatar person={person} size={34} isOnDeep />
            </View>
          ))}
          {members.length > MOST_FACES && (
            <Txt color="#ffffff" style={styles.others}>
              +{members.length - MOST_FACES}
            </Txt>
          )}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hasOthers ? "Switch household" : "Join another household"}
          style={({ pressed }) => [styles.switch, pressed && styles.pressed]}
          onPress={() => setIsChoosing(true)}
        >
          <Txt look="strong" color="#ffffff" style={styles.switchText}>
            {hasOthers ? "Switch" : "Join another"}
          </Txt>
        </Pressable>
      </View>
      {isChoosing && <Households onClose={() => setIsChoosing(false)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  me: { minHeight: 84 },
  version: { textAlign: "center" },
  household: { overflow: "hidden", padding: 16, gap: 14, backgroundColor: colors.deep },
  computer: { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 2 },
  computerText: { flex: 1, fontSize: 14 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#6fe0a8" },
  dotOff: { backgroundColor: colors.trail },
  bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  faces: { flexDirection: "row", alignItems: "center" },
  face: { marginRight: -8, borderWidth: 2, borderColor: colors.deep, borderRadius: 19 },
  others: { marginLeft: 16, fontWeight: "600" },
  switch: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 14,
    borderCurve: "continuous",
    backgroundColor: "rgba(255, 255, 255, 0.16)",
  },
  pressed: { backgroundColor: "rgba(255, 255, 255, 0.28)" },
  switchText: { fontSize: 15 },
});
