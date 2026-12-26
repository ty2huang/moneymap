import { ABILITIES, ROLES } from "@moneymap/client/cloud/roles";
import type { Role } from "@moneymap/client/data/model";
import { SelectField } from "../ui/Field";
import type { Option } from "../ui/Sheet";

const optionOf = (role: Role): Option<Role> => ({
  key: role,
  label: ROLES[role],
  text: ABILITIES[role],
});

export const ROLE_OPTIONS = (["owner", "editor", "viewer"] as const).map(optionOf);
// Owners are made afterwards, from the list of members.
const FIRST_ROLES = ROLE_OPTIONS.filter(({ key }) => key !== "owner");

interface Props {
  label: string;
  value: Role;
  hint?: string;
  onChange: (role: Role) => void;
}

// The role that someone starts with.
export const FirstRoleField = (props: Props) => (
  <SelectField {...props} isTinted options={props.value === "owner" ? ROLE_OPTIONS : FIRST_ROLES} />
);
