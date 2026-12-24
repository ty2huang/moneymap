import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";
import { useHousehold } from "./household";

interface Props {
  title: string;
  subtitle?: string;
  canEdit: boolean;
  // For more than one action, which don't fit beside the title on a phone.
  stackActions?: boolean;
  // The page's actions, which only show to people who can edit.
  children?: ReactNode;
}

export function PageHeader({ title, subtitle, canEdit, stackActions, children }: Props) {
  return (
    <>
      <header className={`page-header ${stackActions ? "stack-actions" : ""}`}>
        <div className="page-heading">
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {canEdit && children && <div className="page-actions">{children}</div>}
      </header>
      {!canEdit && <ViewOnly />}
    </>
  );
}

function ViewOnly() {
  const { name = "this household" } = useHousehold();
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
