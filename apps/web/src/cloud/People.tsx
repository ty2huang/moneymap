import { useState } from "react";
import { Avatar } from "../app/Avatar";
import { ROLES } from "../app/Shell";
import type { Role } from "../data/model";
import { Dialog } from "../ui/Dialog";
import { menuButton } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { Menu, type MenuEntry } from "../ui/Menu";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { ROLE_MESSAGES, roleOf, useHouseholdChange } from "./householdDetails";

type Open =
  | { what: "menu"; userId: string; anchor: Element }
  | { what: "remove"; userId: string }
  | { what: "stepDown"; userId: string; role: Role };

const CHOICES = Object.entries(ROLES) as [Role, string][];

export function People({ householdId, details, isOwner, userId }: CardProps & { userId: string }) {
  const { change } = useHouseholdChange(householdId);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const people = details.members.flatMap(({ user, role, leftAt }) =>
    user && !leftAt ? [{ ...user, userId: user.id, role: roleOf(role) }] : [],
  );
  const owners = people.filter(({ role }) => role === "owner").length;
  const chosen = open && people.find((person) => person.userId === open.userId);
  const isLastOwner = chosen?.role === "owner" && owners === 1;
  const returnFocus = () => menuButton(chosen?.userId ?? "");

  function setRole(person: { userId: string; name: string }, role: Role) {
    close();
    change({
      save: () =>
        households.setMemberRole({
          householdId,
          userId: person.userId,
          role: ROLE_MESSAGES[role],
        }),
      done: `${person.userId === userId ? "You’re" : `${person.name} is`} now ${role === "viewer" ? "a" : "an"} ${role}.`,
    });
  }

  function menuOf(person: { userId: string; name: string; role: Role }): MenuEntry[] {
    const isMe = person.userId === userId;
    const roles: MenuEntry[] = CHOICES.map(([role, label]) => ({
      label,
      isActive: role === person.role,
      isDisabled: isLastOwner && role !== "owner",
      onAction() {
        if (role === person.role) return;
        if (isMe) setOpen({ what: "stepDown", userId, role });
        else setRole(person, role);
      },
    }));
    if (isMe) return roles;
    return [
      ...roles,
      { divider: "roles" },
      {
        label: "Remove from household",
        icon: "trash",
        isDanger: true,
        onAction: () => setOpen({ what: "remove", userId: person.userId }),
      },
    ];
  }

  return (
    <Card
      title="People"
      text="Owners decide who’s here. Editors can change records. Viewers can only look."
    >
      <ul className="people-list">
        {people.map((person) => (
          <li key={person.userId} className="person">
            <Avatar person={person} size={36} />
            <div className="person-text">
              <strong>
                {person.name}
                {person.userId === userId && " (you)"}
              </strong>
              <span>{person.email}</span>
            </div>
            <div className="person-actions">
              <span className={`badge badge-role-${person.role}`}>{ROLES[person.role]}</span>
              {isOwner && (
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={`Actions for ${person.name}`}
                  aria-haspopup="menu"
                  data-menu-for={person.userId}
                  onClick={(e) =>
                    setOpen({ what: "menu", userId: person.userId, anchor: e.currentTarget })
                  }
                >
                  <Icon name="more" />
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {open?.what === "menu" && chosen && (
        <Menu
          label={`Actions for ${chosen.name}`}
          header={isLastOwner ? "The only owner can’t change role" : "Role"}
          anchor={open.anchor}
          entries={menuOf(chosen)}
          onClose={closeMenu}
          returnFocus={returnFocus}
        />
      )}
      {open?.what === "remove" && chosen && (
        <Dialog
          title={`Remove ${chosen.name}?`}
          size="sm"
          submitLabel="Remove"
          isDanger
          onSubmit={() => {
            close();
            change({
              save: () => households.removeMember({ householdId, userId: chosen.userId }),
              done: `${chosen.name} was removed.`,
            });
          }}
          onClose={close}
          returnFocus={returnFocus}
        >
          <p className="confirm-text">
            They lose access within a few minutes, usually right away. What they recorded stays,
            with their name on it.
          </p>
        </Dialog>
      )}
      {open?.what === "stepDown" && chosen && (
        <Dialog
          title="Stop being an owner?"
          size="sm"
          submitLabel="Change my role"
          isDanger
          onSubmit={() => setRole(chosen, open.role)}
          onClose={close}
          returnFocus={returnFocus}
        >
          <p className="confirm-text">Only another owner can make you one again.</p>
        </Dialog>
      )}
    </Card>
  );
}
