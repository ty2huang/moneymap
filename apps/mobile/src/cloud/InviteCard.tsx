import { isSameKey } from "@moneymap/client/cloud/devices";
import type { Invite } from "@moneymap/client/cloud/invites";
import { type HouseholdDetails, ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { Card, Part } from "../ui/Card";
import { Txt } from "../ui/Txt";
import { households } from "./api";
import { useHouseholdChange } from "./householdDetails";
import { InviteLink } from "./InviteLink";
import { useNewInvite, useWhenInvitesWork } from "./invites";
import { RoleField } from "./RoleField";

interface Props {
  householdId: string;
  details: HouseholdDetails;
}

export function InviteCard({ householdId, details }: Props) {
  const { joinRequests, suggestedRole } = details;
  const { change } = useHouseholdChange(householdId);
  const [invite, setInvite] = useState<Invite | null>(null);
  const { create, isCreating } = useNewInvite(householdId, setInvite);
  const when = useWhenInvitesWork(details);
  // Nobody else can use it any more.
  if (invite && joinRequests.some(({ inviteKey }) => isSameKey(inviteKey, invite.key))) {
    setInvite(null);
  }
  return (
    <Part title="Invite people">
      <Card isPadded style={styles.card}>
        {invite ? (
          <>
            <InviteLink invite={invite} />
            <View style={styles.another}>
              <TextLink
                label={isCreating ? "Creating…" : "Create another link"}
                isDisabled={isCreating || when !== null}
                onPress={create}
              />
            </View>
          </>
        ) : (
          <>
            <Txt look="label">
              Each link lets one person ask to join, and an owner lets them in.
            </Txt>
            <ButtonRow>
              <Button
                label={isCreating ? "Creating…" : "Create an invite link"}
                icon="link"
                isDisabled={isCreating || when !== null}
                onPress={create}
              />
            </ButtonRow>
          </>
        )}
        {when && <Txt look="small">You can {when}.</Txt>}
        <RoleField
          withoutOwner
          label="Suggested role"
          value={roleOf(suggestedRole)}
          onChange={(role) =>
            change({
              save: () =>
                households.updateHousehold({ householdId, suggestedRole: ROLE_MESSAGES[role] }),
              expect: (now) => ({ ...now, suggestedRole: ROLE_MESSAGES[role] }),
              done: `People who ask to join will be suggested as ${role === "editor" ? "Editors" : "Viewers"}`,
            })
          }
        />
      </Card>
    </Part>
  );
}

const styles = StyleSheet.create({
  card: { gap: 14 },
  another: { alignItems: "center" },
});
