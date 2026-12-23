import { ROLES } from "../app/Shell";
import type { Role } from "../data/model";

interface Props {
  id?: string;
  label?: string;
  value: Role;
  // Owners are made afterwards, from the list of people.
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
