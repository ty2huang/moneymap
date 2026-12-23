import { useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useReport } from "../app/useReport";
import type { Edit, Plan, RoomEntry } from "../data/model";
import { cad, PLANS } from "../data/plans";
import { fetchRooms, type Room } from "../data/reports";
import { fmtDate } from "../lib/dates";
import { uuidv7 } from "../lib/uuid";
import { DatedList } from "../ui/DatedList";
import { Dialog } from "../ui/Dialog";
import { menuButtonOrMain } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Menu, type MenuEntry } from "../ui/Menu";
import { toast } from "../ui/toast";
import { RoomCard, roomKey } from "./RoomCard";
import { RoomForm } from "./RoomForm";

interface Whose {
  plan: Plan;
  userId: string;
}
type Open =
  | { what: "menu"; whose: Whose; anchor: Element }
  | { what: "form"; whose: Whose | null }
  | { what: "flows" | "history"; whose: Whose };

export function ContributionLimitsPage() {
  const { client, people, me } = useHousehold();
  const entries = useHouseholdState((s) => s.records.roomEntry);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const rooms = useReport(["rooms"], fetchRooms);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  // A menu item can open a dialog just before its menu closes, and that dialog has to stay.
  const closeMenu = () => setOpen((now) => (now?.what === "menu" ? null : now));

  const of = (whose: Whose) => rooms?.people.find((r) => roomKey(r) === roomKey(whose));
  const nameOf = (userId: string) =>
    people.find((p) => p.userId === userId)?.name ?? "Former member";
  const titleOf = ({ plan, userId }: Whose) =>
    userId === me.userId ? `Your ${PLANS[plan].label}` : `${nameOf(userId)}’s ${PLANS[plan].label}`;
  const entriesOf = ({ plan, userId }: Whose) =>
    [...entries.values()].filter((e) => e.plan === plan && e.userId === userId);

  async function save(values: Omit<RoomEntry, "id">) {
    close();
    const { amount, lifetimeLeft } = values;
    const saved = entriesOf(values).find((e) => e.asOf === values.asOf);
    const id = saved?.id ?? uuidv7();
    const edit: Edit = saved
      ? { op: "update", kind: "roomEntry", id, patch: { amount, lifetimeLeft } }
      : { op: "create", kind: "roomEntry", id, record: { ...values, id } };
    if (await saveEdits(client, [edit])) toast(`Saved the ${PLANS[values.plan].label} room`);
  }

  const menuOf = (whose: Whose): MenuEntry[] => [
    ...(canEdit
      ? [
          {
            label: "Update room",
            icon: "refresh",
            onAction: () => setOpen({ what: "form", whose }),
          } as const,
        ]
      : []),
    {
      label: "Contributions and withdrawals",
      icon: "transfer",
      onAction: () => setOpen({ what: "flows", whose }),
    },
    {
      label: "Room you entered",
      icon: "clock",
      onAction: () => setOpen({ what: "history", whose }),
    },
  ];

  // You come first, and people who left come last.
  const everyone = new Set([
    me.userId,
    ...people.map((p) => p.userId),
    ...(rooms?.people ?? []).map((r) => r.userId),
  ]);
  const inOrder = [...everyone].flatMap((userId) => {
    const list = rooms?.people.filter((r) => r.userId === userId) ?? [];
    return list.length ? [{ userId, list }] : [];
  });
  const addButton = (label: string) => (
    <button
      type="button"
      className="btn btn-primary"
      onClick={() => setOpen({ what: "form", whose: null })}
    >
      <Icon name="plus" size={16} /> {label}
    </button>
  );

  return (
    <>
      <PageHeader
        title="Contribution limits"
        subtitle="How much more each of you can put into your TFSA, RRSP and FHSA."
        canEdit={canEdit}
      >
        {inOrder.length > 0 && addButton("Enter room")}
      </PageHeader>
      {rooms && <LeftOut currencies={rooms.leftOut} what="Some contributions" />}
      {rooms?.people.length === 0 && (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="gauge" size={22} />
          </div>
          <h2>No registered accounts yet</h2>
          <p>
            Add a TFSA, RRSP or FHSA on the Accounts page and give it an owner. Transfers into it
            count as contributions.
          </p>
          {canEdit && addButton("Enter room anyway")}
        </div>
      )}
      <div className="rooms">
        {inOrder.map(({ userId, list }) => (
          <section key={userId} aria-label={nameOf(userId)}>
            <h2>{userId === me.userId ? `${nameOf(userId)} (you)` : nameOf(userId)}</h2>
            <div className="asset-cards">
              {list.map((room) => (
                <RoomCard
                  key={roomKey(room)}
                  room={room}
                  title={titleOf(room)}
                  canEdit={canEdit}
                  onEnter={() => setOpen({ what: "form", whose: room })}
                  onOpenMenu={(anchor) => setOpen({ what: "menu", whose: room, anchor })}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {inOrder.length > 0 && (
        <p className="fine-print">
          Worked out from the room you enter and your transfers. Contributions made from elsewhere,
          such as by an employer, count once you add them as transfers. Check with the CRA before a
          large contribution.
        </p>
      )}
      {open?.what === "menu" && (
        <Menu
          label={`Actions for ${titleOf(open.whose)}`}
          anchor={open.anchor}
          entries={menuOf(open.whose)}
          onClose={closeMenu}
        />
      )}
      {open?.what === "form" && (
        <RoomForm
          whose={open.whose}
          onSave={(values) => void save(values)}
          onClose={close}
          returnFocus={() => menuButtonOrMain(open.whose ? roomKey(open.whose) : "")}
        />
      )}
      {open?.what === "flows" && (
        <Flows
          title={titleOf(open.whose)}
          room={of(open.whose)}
          onClose={close}
          returnFocus={() => menuButtonOrMain(roomKey(open.whose))}
        />
      )}
      {open?.what === "history" && (
        <Dialog
          title={`Room entered for ${titleOf(open.whose)}`}
          size="sm"
          onClose={close}
          returnFocus={() => menuButtonOrMain(roomKey(open.whose))}
        >
          <DatedList
            items={entriesOf(open.whose).map((e) => ({
              id: e.id,
              date: e.asOf,
              text: cad(e.amount),
              note:
                e.lifetimeLeft === null
                  ? "Room that day"
                  : `Room that day, ${cad(e.lifetimeLeft)} left for life`,
              ...(canEdit && {
                onDelete: () =>
                  void saveEdits(client, [{ op: "delete", kind: "roomEntry", id: e.id }]),
                deleteLabel: `Delete the room from ${fmtDate(e.asOf)}`,
              }),
            }))}
          />
        </Dialog>
      )}
    </>
  );
}

interface FlowsProps {
  title: string;
  room: Room | undefined;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

function Flows({ title, room, ...dialog }: FlowsProps) {
  const { transfer } = useHouseholdState((s) => s.records);
  const items = (
    [
      ["Contribution", room?.now?.contributions],
      ["Withdrawal", room?.now?.withdrawals],
    ] as const
  ).flatMap(([what, flows]) =>
    (flows ?? []).map(({ transferId, date, amount }) => ({
      id: `${what} ${transferId}`,
      date,
      text: cad(what === "Withdrawal" ? -amount : amount),
      note: [what, transfer.get(transferId)?.description].filter(Boolean).join(" · "),
    })),
  );
  return (
    <Dialog title={title} size="sm" {...dialog}>
      {room?.now ? (
        <DatedList items={items} />
      ) : (
        <p className="confirm-text">Enter the room first, so there’s a day to count from.</p>
      )}
    </Dialog>
  );
}
