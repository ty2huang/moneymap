import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";

interface Props {
  title: string;
  subtitle: string;
  canEdit: boolean;
  // The page's actions, which only show to people who can edit.
  children?: ReactNode;
}

export function PageHeader({ title, subtitle, canEdit, children }: Props) {
  return (
    <>
      <header className="page-header">
        <div className="page-heading">
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>
        {canEdit && children && <div className="page-actions">{children}</div>}
      </header>
      {!canEdit && (
        <div className="callout callout-neutral">
          <Icon name="eye" size={16} />
          <span>
            You have <strong>view-only</strong> access. Ask an owner or editor if something needs
            changing.
          </span>
        </div>
      )}
    </>
  );
}
