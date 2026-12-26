import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { admit } from "@moneymap/client/cloud/invites";
import { type HouseholdDetails, roleOf } from "@moneymap/client/cloud/members";
import { aRole, ROLES } from "@moneymap/client/cloud/roles";
import type { Role } from "@moneymap/client/data/model";
import { ago } from "@moneymap/client/lib/dates";
import type { JoinRequest } from "@moneymap/contract/cloud";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { Avatar } from "../ui/Avatar";
import { Button, ButtonRow } from "../ui/Button";
import { Card } from "../ui/Card";
import { Row } from "../ui/Row";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { households } from "./api";
import { useHouseholdChange } from "./householdDetails";
import { useConnectedClient, useWhenInvitesWork } from "./invites";
import { FirstRoleField } from "./RoleField";

interface Props {
  householdId: string;
  details: HouseholdDetails;
}

export const JoinRequests = ({ householdId, details }: Props) =>
  details.joinRequests.map((request) => (
    <Request key={request.user?.id} householdId={householdId} details={details} request={request} />
  ));

function Request({ householdId, details, request }: Props & { request: JoinRequest }) {
  const { user, askedAt, currentRole } = request;
  const { change, isSaving } = useHouseholdChange(householdId);
  const client = useConnectedClient();
  const when = useWhenInvitesWork(details);
  const [chosenRole, setChosenRole] = useState<Role>();
  // Which of the two is being saved.
  const [answer, setAnswer] = useState<"in" | "out">("in");
  if (!user) return null;
  const { id: userId, name, email } = user;
  const role = currentRole ? roleOf(currentRole) : (chosenRole ?? roleOf(details.suggestedRole));
  const hasLostDevices = details.members.some(
    (member) => member.user?.id === userId && member.lostDevices,
  );
  const after = (now: HouseholdDetails) => ({
    ...now,
    joinRequests: now.joinRequests.filter((one) => one.user?.id !== userId),
  });

  function letIn() {
    setAnswer("in");
    change({
      save: () => admit({ households, householdId, client }, userId, role),
      after,
      problems: { [Code.NotFound]: `${name} isn’t asking to join any more.` },
      done: currentRole ? `${name} is back in` : `${name} joined as ${aRole(role)}`,
    });
  }

  function decline() {
    setAnswer("out");
    change({
      save: () => households.declineJoinRequest({ householdId, userId }),
      after,
      done: `Declined ${name}. They’d need a new link to ask again.`,
    });
  }

  return (
    <Card style={styles.request}>
      <Row
        image={<Avatar person={{ userId, name, role, hasLeft: false }} size={44} />}
        title={`${name} wants ${currentRole ? "back in" : "to join"}`}
        isLong
        text={[email, askedAt && ago(timestampDate(askedAt))].filter(Boolean).join(" · ")}
        style={styles.person}
      />
      <Txt look="small">
        {hasLostDevices
          ? "The devices they used before stop working once you let them in."
          : currentRole
            ? "They used the link you sent."
            : "They used an invite link. Check that it’s the email address you expect."}
      </Txt>
      {!currentRole && <FirstRoleField label="Role" value={role} onChange={setChosenRole} />}
      {when && (
        <Txt look="small" color={colors.warning}>
          You can let them in {when}.
        </Txt>
      )}
      <ButtonRow>
        <Button
          label={isSaving && answer === "out" ? "Declining…" : "Decline"}
          look="secondary"
          isDisabled={isSaving}
          onPress={decline}
        />
        <Button
          label={
            isSaving && answer === "in"
              ? "Letting in…"
              : currentRole
                ? "Let back in"
                : `Let in as ${ROLES[role]}`
          }
          isDisabled={isSaving || when !== null}
          onPress={letIn}
        />
      </ButtonRow>
    </Card>
  );
}

const styles = StyleSheet.create({
  request: { padding: 16, gap: 12 },
  person: { minHeight: 44, paddingHorizontal: 0, paddingVertical: 0 },
});
