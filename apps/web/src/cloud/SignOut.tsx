import { Icon } from "../ui/Icon";
import { leave } from "./leave";

export const SignOut = () => (
  <button type="button" className="btn btn-ghost btn-sm" onClick={() => void leave()}>
    <Icon name="logout" size={16} /> Sign out
  </button>
);
