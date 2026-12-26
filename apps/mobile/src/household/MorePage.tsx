import { useRouter } from "expo-router";
import { Fragment, type ReactNode, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { BackIn } from "../cloud/BackIn";
import { JoinForm } from "../cloud/JoinForm";
import { useLinked } from "../cloud/useDevices";
import { APP_VERSION } from "../device/build";
import { Avatar } from "../ui/Avatar";
import { Card, Divider, Tile } from "../ui/Card";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useHousehold } from "./household";
import { SecurityCode } from "./SecurityCode";

const ROLES = { owner: "Owner", editor: "Editor", viewer: "Viewer" };

export function MorePage() {
  const { client, signOut, switchTo, user, me, name, others } = useHousehold();
  const [open, setOpen] = useState<"join" | "check" | "back in" | null>(null);
  const router = useRouter();
  const { households, waitingFor, linked } = useLinked();
  const lockedOut = households.filter(({ needsInvite }) => needsInvite);
  const waiting = linked.approvals.length;
  const close = () => setOpen(null);
  const { serverKey } = client;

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
        {lockedOut.map(({ id, name }) => (
          <Fragment key={id}>
            <Divider />
            <Line
              image={<Tile icon="home" />}
              title={name}
              detail={
                waitingFor.some((asked) => asked.id === id)
                  ? "Waiting for an owner to let you in"
                  : "Get back in"
              }
              onPress={() => setOpen("back in")}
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
        <Line
          image={<Tile icon="phone" />}
          title="Your devices"
          {...(waiting > 0 && { note: `${waiting} waiting` })}
          onPress={() => router.push("/devices")}
        />
        <Divider />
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
        <Line image={<Tile icon="logout" />} title="Sign out" onPress={signOut} />
      </Card>
      <Txt look="small" style={styles.version}>
        MoneyMap {APP_VERSION}
      </Txt>
      {open === "join" && (
        <Sheet title="Join a household" onClose={close}>
          <SheetBody>
            <Txt look="label">
              Paste the invite link that one of its owners sent you. An owner then lets you in.
            </Txt>
            <JoinForm onDone={close} />
          </SheetBody>
        </Sheet>
      )}
      {open === "back in" && lockedOut.length > 0 && (
        <BackIn
          lockedOut={lockedOut}
          waitingFor={waitingFor}
          onOpen={(id) => {
            close();
            switchTo(id);
          }}
          frame={({ title, text, content, isBusy, onBack }) => (
            <Sheet title={title} isBusy={isBusy} onBack={onBack} onClose={close}>
              <SheetBody>
                <Txt look="label">{text}</Txt>
                {content}
              </SheetBody>
            </Sheet>
          )}
        />
      )}
      {open === "check" && serverKey && (
        <Sheet title="Check your connection" onClose={close}>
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
      <Txt look="strong" numberOfLines={2}>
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
});
