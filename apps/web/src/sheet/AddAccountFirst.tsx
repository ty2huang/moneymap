import { Link } from "@tanstack/react-router";
import { Icon } from "../ui/Icon";

export interface Needs {
  accounts: number;
  title: string;
  text: string;
}

export const AddAccountFirst = ({
  title,
  text,
  canEdit,
}: Omit<Needs, "accounts"> & { canEdit: boolean }) => (
  <div className="card empty">
    <div className="empty-icon">
      <Icon name="wallet" size={22} />
    </div>
    <h2>{title}</h2>
    <p>{text}</p>
    {canEdit && (
      <Link to="/accounts" className="btn btn-primary">
        Go to Accounts
      </Link>
    )}
  </div>
);
