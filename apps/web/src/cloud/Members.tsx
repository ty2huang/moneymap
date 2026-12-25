import { ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import type { Role } from "@moneymap/client/data/model";
import { useState } from "react";
import { Avatar } from "../app/Avatar";
import { ROLES } from "../app/Shell";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { ownersIn, useHouseholdChange } from "./householdDetails";
import { aRole, RoleSelect, RolesHelp } from "./RoleSelect";

interface Person {
  userId: string;
  name: string;
  email: string;
  role: Role;
}

type Open = { what: "remove"; person: Person } | { what: "stepDown"; person: Person; role: Role };

export function Members({ householdId, details, isOwner, userId }: CardProps & { userId: string }) {
  const { change } = useHouseholdChange(householdId);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);

  const people = details.members.flatMap(({ user, role, leftAt }): Person[] =>
    user && !leftAt ? [{ ...user, userId: user.id, role: roleOf(role) }] : [],
  );
  const myRole = people.find((person) => person.userId === userId)?.role ?? "viewer";
  const canChangeMine = isOwner && ownersIn(details) > 1;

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
          return (
            <li key={person.userId} className="member-row">
              <Avatar person={person} size={36} />
              <div className="member-info">
                <div className="member-name">
                  <span className="name-text">{person.name}</span>
                  {isMe && <span className="badge">You</span>}
                </div>
                <div className="member-email">{person.email}</div>
              </div>
              <div className="member-role">
                {(isMe ? canChangeMine : isOwner) ? (
                  <RoleSelect
                    label={`Role for ${person.name}`}
                    value={person.role}
                    onChange={(role) =>
                      isMe ? setOpen({ what: "stepDown", person, role }) : setRole(person, role)
                    }
                  />
                ) : (
                  <span className={`badge badge-role-${person.role}`}>{ROLES[person.role]}</span>
                )}
              </div>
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
