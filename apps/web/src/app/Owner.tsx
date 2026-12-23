import { Icon } from "../ui/Icon";
import { Avatar } from "./Avatar";
import { useHousehold } from "./household";

// No user id is joint.
export function Owner({ userId }: { userId: string | null }) {
  const { people } = useHousehold();
  if (!userId) {
    return (
      <span className="owner">
        <span className="avatar avatar-joint" style={{ width: 22, height: 22 }}>
          <Icon name="users" size={12} />
        </span>
        Joint
      </span>
    );
  }
  const person = people.find((p) => p.userId === userId);
  return (
    <span className="owner">
      {person && <Avatar person={person} size={22} />}
      {person ? person.name.split(" ")[0] : "Former member"}
    </span>
  );
}
