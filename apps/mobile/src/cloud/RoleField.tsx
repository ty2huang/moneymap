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
const WITHOUT_OWNER = ROLE_OPTIONS.filter(({ key }) => key !== "owner");

interface Props {
  label: string;
  value: Role;
  // Leaves out Owner.
  withoutOwner?: boolean;
  onChange: (role: Role) => void;
}

export const RoleField = ({ withoutOwner = false, ...field }: Props) => (
  <SelectField {...field} isTinted options={withoutOwner ? WITHOUT_OWNER : ROLE_OPTIONS} />
);
