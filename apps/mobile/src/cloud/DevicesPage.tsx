import { isSameKey, keyId } from "@moneymap/client/cloud/devices";
import { aboutDevice, signedInText } from "@moneymap/client/cloud/deviceWords";
import { KIND_ICONS } from "@moneymap/client/look/devices";
import type { Device } from "@moneymap/contract/cloud";
import { Fragment, useState } from "react";
import { StyleSheet, View } from "react-native";
import { LONGEST_NAME } from "../device/thisDevice";
import { losingText } from "../household/leave";
import { Button, ButtonRow, IconButton } from "../ui/Button";
import { Card, Divider, Part, Tile } from "../ui/Card";
import { confirm } from "../ui/confirm";
import { InputField } from "../ui/Field";
import { Icon } from "../ui/Icon";
import { Page } from "../ui/Page";
import { Actions, Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useApprovals } from "./Approvals";
import { useDevicesChange, useLinked, useRemoveDevice } from "./useDevices";

export function DevicesPage({ onBack }: { onBack: () => void }) {
  const { linked } = useLinked();
  const { devices } = linked;
  const remove = useRemoveDevice();
  const [open, setOpen] = useState<{ what: "menu" | "rename"; device: Device } | null>(null);
  const isOnly = devices.length === 1;
  const isThis = ({ publicKey }: Device) => isSameKey(publicKey, linked.key.publicKey);

  const askToRemove = (device: Device) =>
    confirm({
      title: `Remove ${device.name}?`,
      text: isThis(device)
        ? [
            losingText(),
            "You’re signed out here, and it can’t open any of your households. To use it again, you’d approve it again.",
          ]
            .filter(Boolean)
            .join(" ")
        : "It’s signed out and can’t open any of your households. To use it again, you’d approve it again.",
      action: "Remove device",
      isDanger: true,
      onConfirm: () => remove(device.publicKey, `Removed ${device.name}`),
    });

  return (
    <Page title="Your devices" onBack={onBack}>
      <Waiting />
      <Txt look="label" style={styles.intro}>
        They open every household you’re in.
      </Txt>
      <Card>
        {devices.map((device, i) => (
          <Fragment key={keyId(device.publicKey)}>
            {i > 0 && <Divider />}
            <View style={styles.row}>
              <Tile icon={KIND_ICONS[device.kind]} />
              <View style={styles.about}>
                <Txt look="strong">{device.name}</Txt>
                {isThis(device) && (
                  <Txt look="small" color={colors.accent}>
                    This device
                  </Txt>
                )}
                <Txt look="small">{aboutDevice(device, isThis(device))}</Txt>
              </View>
              <IconButton
                icon={isOnly ? "pencil" : "more"}
                label={isOnly ? `Rename ${device.name}` : `Rename or remove ${device.name}`}
                onPress={() => setOpen({ what: isOnly ? "rename" : "menu", device })}
              />
            </View>
          </Fragment>
        ))}
        <Divider />
        <View style={styles.note}>
          <Icon name={isOnly ? "alert" : "plus"} size={18} color={colors.text3} />
          <Txt look="label" style={styles.about}>
            {isOnly
              ? "Add a second one, so you can still get in if you lose this phone. Just sign in to MoneyMap on it."
              : "To add one, sign in to MoneyMap on it."}
          </Txt>
        </View>
      </Card>
      {open?.what === "menu" && (
        <Actions
          title={open.device.name}
          actions={[
            {
              label: "Rename",
              icon: "pencil",
              onPress: () => setOpen({ what: "rename", device: open.device }),
            },
            {
              label: "Remove",
              icon: "x",
              isDanger: true,
              onPress: () => askToRemove(open.device),
            },
          ]}
          onClose={() => setOpen(null)}
        />
      )}
      {open?.what === "rename" && (
        <RenameSheet device={open.device} onClose={() => setOpen(null)} />
      )}
    </Page>
  );
}

function RenameSheet({ device, onClose }: { device: Device; onClose: () => void }) {
  const { change } = useDevicesChange();
  const [name, setName] = useState(device.name);
  const [error, setError] = useState<string>();
  const submit = () => {
    const typed = name.trim();
    if (!typed) {
      setError("Enter a name.");
      return;
    }
    onClose();
    if (typed === device.name) return;
    change({ save: (own) => own.rename(device.publicKey, typed), done: "Device renamed" });
  };
  return (
    <Sheet title="Rename device" onClose={onClose}>
      <SheetBody>
        <InputField
          label="Name"
          autoFocus
          selectTextOnFocus
          maxLength={LONGEST_NAME}
          value={name}
          error={error}
          onChange={(typed) => {
            setName(typed);
            setError(undefined);
          }}
          onSubmitEditing={submit}
        />
        <ButtonRow>
          <Button label="Save" onPress={submit} />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}

function Waiting() {
  const { approvals } = useLinked().linked;
  const { ask, decline, isDeclining } = useApprovals();
  if (!approvals.length) return null;
  return (
    <Part title="Waiting for approval">
      {approvals.map((approval) => (
        <Card key={approval.id} style={styles.waiting}>
          <View style={styles.asking}>
            <Tile icon={KIND_ICONS[approval.kind]} />
            <View style={styles.about}>
              <Txt look="strong">{approval.name}</Txt>
              <Txt look="small">{signedInText(approval)}</Txt>
            </View>
          </View>
          <ButtonRow>
            <Button
              label="It’s not me"
              look="secondary"
              isDisabled={isDeclining}
              onPress={() => decline(approval)}
            />
            <Button label="Approve…" isDisabled={isDeclining} onPress={() => ask(approval)} />
          </ButtonRow>
        </Card>
      ))}
    </Part>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 10,
  },
  about: { flex: 1 },
  note: { flexDirection: "row", alignItems: "center", gap: 12, padding: 16 },
  intro: { paddingHorizontal: 4 },
  waiting: { padding: 16, gap: 14 },
  asking: { flexDirection: "row", alignItems: "center", gap: 12 },
});
