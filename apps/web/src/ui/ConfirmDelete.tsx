import type { ReactNode } from "react";
import { RecordDialog } from "./Dialog";
import { Icon } from "./Icon";

interface Props {
  title: string;
  onDelete: () => void;
  onClose: () => void;
  returnFocus?: () => HTMLElement | null;
  children: ReactNode;
}

export const ConfirmDelete = ({ title, onDelete, children, ...dialog }: Props) => (
  <RecordDialog
    title={title}
    size="sm"
    submitLabel="Delete"
    isDanger
    onSubmit={onDelete}
    {...dialog}
  >
    <p className="confirm-text">{children}</p>
  </RecordDialog>
);

export const DeleteButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn btn-ghost btn-sm danger-text" onClick={onClick}>
    <Icon name="trash" size={14} /> Delete
  </button>
);
