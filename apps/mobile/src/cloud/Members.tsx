import type { Invite } from "@moneymap/client/cloud/invites";
import {
  type HouseholdDetails,
  otherOwners,
  ROLE_MESSAGES,
  roleOf,
} from "@moneymap/client/cloud/members";
import { aRole, ROLES } from "@moneymap/client/cloud/roles";
import type { Member, Role } from "@moneymap/client/data/model";
import { firstName } from "@moneymap/client/lib/words";
import { useState } from "react";
import { StyleSheet } from "react-native";
import { Avatar } from "../ui/Avatar";
import { Button, ButtonRow } from "../ui/Button";
import { Part, Rows } from "../ui/Card";
import { confirm } from "../ui/confirm";
import { Chevron, Row } from "../ui/Row";
import { OptionRow, Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { households } from "./api";
import { useHouseholdChange } from "./householdDetails";
import { InviteLink } from "./InviteLink";
import { useNewInvite, useWhenInvitesWork } from "./invites";
import { ROLE_OPTIONS } from "./RoleField";

interface Person extends Member {
  email: string;
  // The household's computer won't let their devices in until an owner has sent them a new link.
  needsInvite: boolean;
  lostDevices: boolean;
}

interface Props {
  householdId: string;
  details: HouseholdDetails;
  isOwner: boolean;
  userId: string;
}

export function Members({ householdId, details, isOwner, userId }: Props) {
  const { change } = useHouseholdChange(householdId);
  const [openId, setOpenId] = useState<string | null>(null);
  const close = () => setOpenId(null);
  const people = details.members.flatMap(
    ({ user, role, leftAt, needsInvite, lostDevices }): Person[] =>
      user && !leftAt
        ? [
            {
              userId: user.id,
              name: user.name,
              email: user.email,
              role: roleOf(role),
              hasLeft: false,
              needsInvite,
              lostDevices,
            },
          ]
        : [],
  );
  const canChangeMine = isOwner && otherOwners(details, userId).letIn > 0;
  const open = people.find((person) => person.userId === openId);

  function setRole({ userId: changedId, name }: Person, role: Role) {
    change({
      save: () =>
        households.setMemberRole({ householdId, userId: changedId, role: ROLE_MESSAGES[role] }),
      expect: (now) => ({
        ...now,
        members: now.members.map((member) =>
          member.user?.id === changedId ? { ...member, role: ROLE_MESSAGES[role] } : member,
        ),
      }),
      done: `${changedId === userId ? "You’re" : `${name} is`} now ${aRole(role)}`,
    });
  }

  function choose(person: Person, role: Role) {
    close();
    if (role === person.role) return;
    if (person.userId !== userId) return setRole(person, role);
    confirm({
      title: "Stop being an owner?",
      text: "Only another owner can make you one again.",
      action: "Change my role",
      isDanger: true,
      onConfirm: () => setRole(person, role),
    });
  }

  function askToRemove({ userId: removedId, name }: Person) {
    close();
    confirm({
      title: `Remove ${name}?`,
      text: `${name} will lose access within a few minutes, usually right away. Accounts and assets they own stay in the household.`,
      action: "Remove member",
      isDanger: true,
      onConfirm: () =>
        change({
          save: () => households.removeMember({ householdId, userId: removedId }),
          after: (now) => ({
            ...now,
            members: now.members.filter((member) => member.user?.id !== removedId),
          }),
          done: `Removed ${name}`,
        }),
    });
  }

  return (
    <Part title="Members">
      <Rows>
        {people.map((person) => {
          const isMe = person.userId === userId;
          const isLockedOut = isOwner && !isMe && person.needsInvite;
          const canOpen = isMe ? canChangeMine : isOwner;
          return (
            <Row
              key={person.userId}
              image={<Avatar person={person} size={40} />}
              title={`${person.name}${isMe ? " (you)" : ""}`}
              text={isLockedOut ? undefined : person.email}
              after={
                <>
                  <Txt look="label" style={styles.role}>
                    {ROLES[person.role]}
                  </Txt>
                  {canOpen && <Chevron isDown />}
                </>
              }
              onPress={canOpen ? () => setOpenId(person.userId) : undefined}
            >
              {isLockedOut && (
                <Txt look="small" color={colors.warning}>
                  {person.lostDevices ? "Needs to be let back in" : "Needs an invite link"}
                </Txt>
              )}
            </Row>
          );
        })}
      </Rows>
      {!isOwner && (
        <Txt look="small" style={styles.note}>
          Only owners can invite people or change roles.
        </Txt>
      )}
      {open && (
        <Sheet title={open.name} onClose={close}>
          <SheetBody>
            {open.needsInvite && open.userId !== userId ? (
              <NewLink householdId={householdId} details={details} person={open} />
            ) : (
              <Rows inset={20}>
                {ROLE_OPTIONS.map((option) => (
                  <OptionRow
                    key={option.key}
                    option={option}
                    isChosen={option.key === open.role}
                    onPress={() => choose(open, option.key)}
                  />
                ))}
              </Rows>
            )}
            {open.userId !== userId && (
              <ButtonRow>
                <Button
                  label="Remove from household"
                  look="danger"
                  onPress={() => askToRemove(open)}
                />
              </ButtonRow>
            )}
          </SheetBody>
        </Sheet>
      )}
    </Part>
  );
}

interface NewLinkProps {
  householdId: string;
  details: HouseholdDetails;
  person: Person;
}

// For someone whose devices the household's computer doesn't know.
function NewLink({ householdId, details, person }: NewLinkProps) {
  const [invite, setInvite] = useState<Invite>();
  const { create, isCreating } = useNewInvite(householdId, setInvite);
  const when = useWhenInvitesWork(details);
  const name = firstName(person);
  if (details.joinRequests.some(({ user }) => user?.id === person.userId)) {
    return <Txt color={colors.text2}>{name} used the link, and is waiting for you to answer.</Txt>;
  }
  return (
    <>
      <Txt color={colors.text2}>
        {name} needs a new invite link to get back in. Send it yourself, and only if {name} asked
        for it.
      </Txt>
      {invite ? (
        <InviteLink invite={invite} />
      ) : (
        <ButtonRow>
          <Button
            label={isCreating ? "Creating…" : "Create a link"}
            isDisabled={isCreating || when !== null}
            onPress={create}
          />
        </ButtonRow>
      )}
      {when && <Txt look="small">You can {when}.</Txt>}
    </>
  );
}

const styles = StyleSheet.create({
  role: { fontWeight: "500" },
  note: { paddingHorizontal: 4 },
});
