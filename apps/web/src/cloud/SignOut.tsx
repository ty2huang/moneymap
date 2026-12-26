import { Icon } from "../ui/Icon";
import { useLeave } from "./leave";

export function SignOut() {
  const leave = useLeave();
  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void leave()}>
      <Icon name="logout" size={16} /> Sign out
    </button>
  );
}
