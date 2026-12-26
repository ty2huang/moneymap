import type { Invite } from "@moneymap/client/cloud/invites";
import { otherOwners, ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { aRole, ROLES } from "@moneymap/client/cloud/roles";
import type { Role } from "@moneymap/client/data/model";
import { firstName } from "@moneymap/client/lib/words";
import { type ReactNode, useState } from "react";
import { Avatar } from "../app/Avatar";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { InviteField } from "./InviteField";
import { useNewInvite, useWhenInvitesWork } from "./invites";
import { RoleSelect, RolesHelp } from "./RoleSelect";

interface Person {
  userId: string;
  name: string;
  email: string;
  role: Role;
  // The household's computer won't let their devices in until an owner has sent them a new link.
  needsInvite: boolean;
  lostDevices: boolean;
}

type Open =
  | { what: "invite"; person: Person; invite: Invite }
  | { what: "remove"; person: Person }
  | { what: "stepDown"; person: Person; role: Role };

export function Members({ householdId, details, isOwner, userId }: CardProps & { userId: string }) {
  const { change } = useHouseholdChange(householdId);
  const when = useWhenInvitesWork(details);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const people = details.members.flatMap(
    ({ user, role, leftAt, needsInvite, lostDevices }): Person[] =>
      user && !leftAt
        ? [{ ...user, userId: user.id, role: roleOf(role), needsInvite, lostDevices }]
        : [],
  );
  const isAsking = ({ userId }: Person) =>
    details.joinRequests.some(({ user }) => user?.id === userId);
  const myRole = people.find((person) => person.userId === userId)?.role ?? "viewer";
  const canChangeMine = isOwner && otherOwners(details, userId).letIn > 0;

  const setRole = (person: Person, role: Role) =>
    change({
      save: () =>
        households.setMemberRole({
          householdId,
          userId: person.userId,
          role: ROLE_MESSAGES[role],
        }),
      expect: (now) => ({
        ...now,
        members: now.members.map((member) =>
          member.user?.id === person.userId ? { ...member, role: ROLE_MESSAGES[role] } : member,
        ),
      }),
      done: (
        <>
          {person.userId === userId ? (
            "You’re"
          ) : (
            <>
              <strong>{person.name}</strong> is
            </>
          )}{" "}
          now {aRole(role)}
        </>
      ),
    });

  return (
    <Card
      title="Members"
      text="Everyone here can see this household’s accounts, assets and transactions."
    >
      <ul className="member-list">
        {people.map((person) => {
          const isMe = person.userId === userId;
          const isLockedOut = isOwner && !isMe && person.needsInvite;
          let role: ReactNode;
          if (isLockedOut) {
            role = isAsking(person) ? null : (
              <NewLink
                householdId={householdId}
                when={when}
                person={person}
                onMade={(invite) => setOpen({ what: "invite", person, invite })}
              />
            );
          } else if (isMe ? canChangeMine : isOwner) {
            role = (
              <RoleSelect
                label={`Role for ${person.name}`}
                value={person.role}
                onChange={(role) =>
                  isMe ? setOpen({ what: "stepDown", person, role }) : setRole(person, role)
                }
              />
            );
          } else {
            role = <span className={`badge badge-role-${person.role}`}>{ROLES[person.role]}</span>;
          }
          return (
            <li key={person.userId} className="member-row">
              <Avatar person={person} size={36} />
              <div className="member-info">
                <div className="member-name">
                  <span className="name-text">{person.name}</span>
                  {isMe && <span className="badge">You</span>}
                </div>
                <div className={`member-email ${isLockedOut ? "late" : ""}`}>
                  {!isLockedOut
                    ? person.email
                    : person.lostDevices
                      ? "Needs to be let back in"
                      : "Needs an invite link"}
                </div>
              </div>
              <div className="member-role">{role}</div>
              {isOwner &&
                (isMe ? (
                  <span className="icon-btn-spacer" />
                ) : (
                  <button
                    type="button"
                    className="icon-btn"
                    title="Remove from household"
                    aria-label={`Remove ${person.name}`}
                    onClick={() => setOpen({ what: "remove", person })}
                  >
                    <Icon name="x" size={16} />
                  </button>
                ))}
            </li>
          );
        })}
      </ul>
      {!isOwner && (
        <div className="card-note">
          <Icon name="info" size={16} />
          <span>
            Only owners can invite people or change roles. You’re {aRole(myRole)} in this household.
          </span>
          <RolesHelp />
        </div>
      )}
      {open?.what === "invite" && (
        <Dialog title={`Let ${firstName(open.person)} back in`} size="sm" onClose={close}>
          <InviteField label={`Invite link for ${firstName(open.person)}`} invite={open.invite} />
          <p className="confirm-text">
            Send it to {firstName(open.person)} yourself. If {firstName(open.person)} didn’t ask for
            it, don’t.
          </p>
        </Dialog>
      )}
      {open?.what === "remove" && (
        <Dialog
          title={`Remove ${open.person.name}?`}
          size="sm"
          submitLabel="Remove member"
          isDanger
          onSubmit={() => {
            close();
            change({
              save: () => households.removeMember({ householdId, userId: open.person.userId }),
              done: (
                <>
                  Removed <strong>{open.person.name}</strong>
                </>
              ),
            });
          }}
          onClose={close}
        >
          <p className="confirm-text">
            {open.person.name} will lose access within a few minutes, usually right away. Accounts
            and assets they own stay in the household.
          </p>
        </Dialog>
      )}
      {open?.what === "stepDown" && (
        <Dialog
          title="Stop being an owner?"
          size="sm"
          submitLabel="Change my role"
          isDanger
          onSubmit={() => {
            close();
            setRole(open.person, open.role);
          }}
          onClose={close}
        >
          <p className="confirm-text">Only another owner can make you one again.</p>
        </Dialog>
      )}
    </Card>
  );
}

interface NewLinkProps {
  householdId: string;
  // As useWhenInvitesWork says.
  when: string | null;
  person: Person;
  onMade: (invite: Invite) => void;
}

function NewLink({ householdId, when, person, onMade }: NewLinkProps) {
  const { create, isCreating } = useNewInvite(householdId, onMade);
  return (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      aria-label={`Send ${person.name} a new link`}
      title={when ? `You can ${when}` : undefined}
      disabled={isCreating || !!when}
      onClick={create}
    >
      Send a new link
    </button>
  );
}
