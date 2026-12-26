import { ABILITIES, ROLES } from "@moneymap/client/cloud/roles";
import type { Role } from "@moneymap/client/data/model";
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

export const RolesHelp = () => (
  <Tip label="What each role can do" className="help-btn" iconSize={16}>
    {Object.entries(ABILITIES).map(([role, text]) => (
      <span key={role} className="tip-row">
        <strong>{ROLES[role as Role]}</strong> {text}
      </span>
    ))}
  </Tip>
);
