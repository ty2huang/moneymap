import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";

export const AddAccountFirst = ({ children }: { children: ReactNode }) => (
  <div className="card empty">
    <div className="empty-icon">
      <Icon name="wallet" size={22} />
    </div>
    <h2>Add an account first</h2>
    <p>{children}</p>
    <Link to="/accounts" className="btn btn-primary">
      Go to Accounts
    </Link>
  </div>
);
