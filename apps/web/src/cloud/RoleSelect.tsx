import type { Role } from "@moneymap/client/data/model";
import { ROLES } from "../app/Shell";
import { Tip } from "../ui/Tip";

interface Props {
  id?: string;
  label?: string;
  value: Role;
  // Owners are made afterwards, from the list of members.
  withoutOwner?: boolean;
  onChange: (role: Role) => void;
}

export const RoleSelect = ({ id, label, value, withoutOwner, onChange }: Props) => (
  <select
    id={id}
    className="select select-auto select-sm"
    aria-label={label}
    value={value}
    onChange={(e) => onChange(e.target.value as Role)}
  >
    {Object.entries(ROLES)
      .filter(([role]) => !withoutOwner || role !== "owner")
      .map(([role, name]) => (
        <option key={role} value={role}>
          {name}
        </option>
      ))}
  </select>
);

const ABILITIES: Record<Role, string> = {
  owner:
    "Everything an editor can do, plus manage members, roles, the invite code and household settings.",
  editor: "Add and edit accounts, assets, categories, transactions, transfers and investments.",
  viewer: "Sees everything, changes nothing. Good for an accountant or advisor.",
};

export const RolesHelp = () => (
  <Tip label="What each role can do" className="help-btn" iconSize={16}>
    {Object.entries(ABILITIES).map(([role, text]) => (
      <span key={role} className="tip-row">
        <strong>{ROLES[role as Role]}</strong> {text}
      </span>
    ))}
  </Tip>
);

// Such as "an Editor".
export const aRole = (role: Role) => `${role === "viewer" ? "a" : "an"} ${ROLES[role]}`;
