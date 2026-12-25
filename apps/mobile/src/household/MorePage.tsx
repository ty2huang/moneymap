import { useRouter } from "expo-router";
import { Fragment, type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { openHousehold } from "../cloud/chosenHousehold";
import { JoinForm } from "../cloud/JoinForm";
import { signOutNow } from "../cloud/signOutNow";
import { APP_VERSION } from "../device/build";
import { Avatar } from "../ui/Avatar";
import { Card, Divider, Tile } from "../ui/Card";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { Sheet } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { onceSaved, useHousehold } from "./household";
import { SecurityCode } from "./SecurityCode";

const ROLES = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export function MorePage() {
  const router = useRouter();
  const { client, user, me, name, others } = useHousehold();
  const [open, setOpen] = useState<"join" | "check" | null>(null);
  const close = () => setOpen(null);
  const { serverKey } = client;

  const switchTo = (id: string) =>
    onceSaved(client, "switch", () => {
      router.navigate("/");
      openHousehold(id);
    });

  return (
    <Page title="More">
      <Card>
        <Line
          image={<Avatar person={me} size={36} />}
          title={me.name}
          detail={user.email}
          note={ROLES[me.role]}
        />
      </Card>
      <Card>
        <Line
          image={<Tile icon="home" color={colors.accent} />}
          title={name}
          detail="Open now"
          after={<Icon name="check" color={colors.accent} />}
        />
        {others.map((other) => (
          <Fragment key={other.id}>
            <Divider />
            <Line
              image={<Tile icon="home" />}
              title={other.name}
              detail="Switch to this household"
              onPress={() => switchTo(other.id)}
            />
          </Fragment>
        ))}
        <Divider />
        <Line
          image={<Tile icon="key" />}
          title="Join a household"
          onPress={() => setOpen("join")}
        />
      </Card>
      <Card>
        {serverKey && (
          <>
            <Line
              image={<Tile icon="shield" />}
              title="Check your connection"
              onPress={() => setOpen("check")}
            />
            <Divider />
          </>
        )}
        <Line
          image={<Tile icon="logout" />}
          title="Sign out"
          onPress={() => onceSaved(client, "sign out", () => void signOutNow())}
        />
      </Card>
      <Txt look="small" style={styles.version}>
        MoneyMap {APP_VERSION}
      </Txt>
      {open === "join" && (
        <Sheet title="Join a household" onClose={close}>
          <View style={styles.sheet}>
            <Txt look="label">
              Enter the invite code a household owner shared with you. One of its owners then lets
              you in.
            </Txt>
            <JoinForm email={user.email} onDone={close} />
          </View>
        </Sheet>
      )}
      {open === "check" && serverKey && (
        <Sheet title="Check your connection" onClose={close}>
          <View style={styles.sheet}>
            <Txt look="label">
              Your records are encrypted between this phone and your household’s computer. To be
              sure it’s the right one, open MoneyMap Server on it and find its security code. It
              should be this one:
            </Txt>
            <SecurityCode serverKey={serverKey} />
          </View>
        </Sheet>
      )}
    </Page>
  );
}

interface LineProps {
  image: ReactNode;
  title: string;
  detail?: string;
  note?: string;
  after?: ReactNode;
  onPress?: () => void;
}

const Line = ({ image, title, detail, note, after, onPress }: LineProps) => (
  <Pressable
    accessibilityRole={onPress ? "button" : "text"}
    disabled={!onPress}
    style={({ pressed }) => [styles.line, pressed && styles.pressed]}
    onPress={onPress}
  >
    {image}
    <View style={styles.text}>
      <Txt look="strong" numberOfLines={1}>
        {title}
      </Txt>
      {detail && (
        <Txt look="small" numberOfLines={1}>
          {detail}
        </Txt>
      )}
    </View>
    {note && <Txt look="small">{note}</Txt>}
    {after ?? (onPress && <Icon name="chevronRight" size={18} color={colors.text3} />)}
  </Pressable>
);

const styles = StyleSheet.create({
  line: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  pressed: { backgroundColor: colors.surface2 },
  text: { flex: 1 },
  version: { textAlign: "center" },
  sheet: { paddingHorizontal: 20, paddingTop: 4, paddingBottom: 20, gap: 14 },
});
