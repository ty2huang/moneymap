import { type ReactNode, use } from "react";
import { Icon } from "../ui/Icon";
import { HouseholdContext, useHousehold, useHouseholdState } from "./household";
import { OthersHere } from "./OthersHere";

interface Props {
  title: string;
  subtitle?: ReactNode;
  canEdit: boolean;
  // For more than one action, which don't fit beside the title on a phone.
  stackActions?: boolean;
  // The page's actions, which only show to people who can edit.
  children?: ReactNode;
}

export function PageHeader({ title, subtitle, canEdit, stackActions, children }: Props) {
  // The Household page also shows while the household itself isn't open.
  const isOpen = use(HouseholdContext) !== null;
  return (
    <>
      <header className={`page-header ${stackActions ? "stack-actions" : ""}`}>
        <div className="page-heading">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {isOpen && <OthersHere />}
        {canEdit && children && <div className="page-actions">{children}</div>}
      </header>
      {!canEdit && <ViewOnly />}
    </>
  );
}

function ViewOnly() {
  const { name = "this household" } = useHousehold();
  const reconnecting = useHouseholdState((s) => s.status !== "live" && s.role !== "viewer");
  if (reconnecting)
    return (
      <div className="callout callout-neutral" role="status">
        Reconnecting… You can edit again when your home server is back.
      </div>
    );
  return (
    <div className="callout callout-neutral">
      <Icon name="eye" size={16} />
      <span>
        You have <strong>view-only</strong> access to {name}. Ask an owner or editor if something
        needs changing.
      </span>
    </div>
  );
}
