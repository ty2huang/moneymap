import { HouseholdPage } from "./HouseholdPage";
import { PageButton } from "./PageButton";

interface Props {
  householdId: string;
  unsaved: number;
}

export const HouseholdButton = (props: Props) => (
  <PageButton
    label="Manage household"
    page={(onBack) => <HouseholdPage {...props} onBack={onBack} />}
  />
);
