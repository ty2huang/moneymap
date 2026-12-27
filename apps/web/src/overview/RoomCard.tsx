import { roomKey, roomsByPlan } from "@moneymap/client/contributions/rooms";
import { cad, PLANS } from "@moneymap/client/data/plans";
import { fetchRooms, type Room } from "@moneymap/client/data/reports";
import { useHousehold } from "../app/household";
import { useReport } from "../app/useReport";
import { Meter, toneClass } from "../contributions/Meter";
import { LeftOut } from "../ui/LeftOut";
import { PlainList } from "../ui/PlainList";
import { OverviewCard } from "./OverviewCard";

// Nothing shows if nobody has a plan with a limit.
export function RoomCard() {
  const { people } = useHousehold();
  const rooms = useReport(["rooms"], fetchRooms);
  if (!rooms?.people.length) return null;
  return (
    <OverviewCard
      title="Contribution room"
      more={{ label: "See limits", page: "contributionLimits" }}
    >
      <PlainList className="room-lines">
        {roomsByPlan(rooms, people).flatMap(({ list }) =>
          list.map((room) => <Line key={roomKey(room)} room={room} />),
        )}
      </PlainList>
      <LeftOut currencies={rooms.leftOut} what="Some contributions" />
    </OverviewCard>
  );
}

function Line({ room: { plan, userId, now } }: { room: Room }) {
  const { people } = useHousehold();
  const name = people.find((p) => p.userId === userId)?.name.split(" ")[0] ?? "Former member";
  return (
    <li>
      <div className="room-line">
        <span>
          {PLANS[plan].label} · {name}
        </span>
        {now ? (
          <strong className={toneClass(now)}>
            {cad(Math.abs(now.left))} {now.left < 0 ? "over" : "left"}
          </strong>
        ) : (
          <span>Not set</span>
        )}
      </div>
      {now && <Meter now={now} />}
    </li>
  );
}
