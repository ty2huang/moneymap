import type { Edit, Plan, RoomEntry } from "@moneymap/client/data/model";
import { cad, PLAN_KEYS, PLANS } from "@moneymap/client/data/plans";
import { fetchRooms, type Room, type Rooms } from "@moneymap/client/data/reports";
import { fmtDate, todayISO } from "@moneymap/client/lib/dates";
import { uuidv7 } from "@moneymap/client/lib/uuid";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { saveEdits, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useReport } from "../app/useReport";
import { DatedList } from "../ui/DatedList";
import { menuButtonOrMain } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Tip } from "../ui/Tip";
import { toast } from "../ui/toast";
import { PersonRoom, roomKey } from "./PersonRoom";
import { RoomForm } from "./RoomForm";

type Whose = Pick<Room, "plan" | "userId">;

export function ContributionLimitsPage() {
  const { client, people } = useHousehold();
  const entries = useHouseholdState((s) => s.records.roomEntry);
  const canEdit = useHouseholdState((s) => s.role !== "viewer");
  const rooms = useReport(["rooms"], fetchRooms);
  // Null whose is for anyone and any plan.
  const [form, setForm] = useState<{ whose: Whose | null } | null>(null);
  const close = () => setForm(null);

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

  // The same order as everywhere else, and people who left come last.
  const placeOf = ({ userId }: Room) => {
    const at = people.findIndex((p) => p.userId === userId);
    return at < 0 ? people.length : at;
  };
  const plans = PLAN_KEYS.map((plan) => ({
    plan,
    list: (rooms?.people ?? [])
      .filter((room) => room.plan === plan)
      .sort((a, b) => placeOf(a) - placeOf(b)),
  })).filter(({ list }) => list.length);

  return (
    <>
      <PageHeader
        title="Contribution limits"
        subtitle={`As of ${fmtDate(todayISO())}`}
        canEdit={canEdit}
      >
        {rooms && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setForm({ whose: null })}
          >
            <Icon name="plus" size={16} /> Set room
          </button>
        )}
      </PageHeader>
      {rooms && <LeftOut currencies={rooms.leftOut} what="Some contributions" />}
      {rooms && !plans.length && (
        <div className="card empty">
          <div className="empty-icon">
            <Icon name="gauge" size={22} />
          </div>
          <h2>No TFSAs, RRSPs or FHSAs yet</h2>
          <p>Room is kept for each person with a TFSA, an RRSP or an FHSA in this household.</p>
          {canEdit && (
            <Link to="/accounts" className="btn btn-primary">
              Go to Accounts
            </Link>
          )}
        </div>
      )}
      <div className="stack">
        {plans.map(({ plan, list }) => (
          <PlanCard
            key={plan}
            plan={plan}
            list={list}
            limit={plan === "tfsa" ? (rooms?.tfsaLimit ?? null) : null}
            canEdit={canEdit}
            onUpdate={(whose) => setForm({ whose })}
          />
        ))}
      </div>
      {form && (
        <RoomForm
          whose={form.whose}
          room={rooms?.people.find((room) => form.whose && roomKey(room) === roomKey(form.whose))}
          onSave={(values) => void save(values)}
          onClose={close}
          returnFocus={() => menuButtonOrMain(form.whose ? roomKey(form.whose) : "")}
        >
          {form.whose && entriesOf(form.whose).length > 0 && (
            <DatedList
              title="Room entered before"
              amount="Room"
              items={entriesOf(form.whose).map((e) => ({
                id: e.id,
                date: e.asOf,
                text:
                  e.lifetimeLeft === null
                    ? cad(e.amount)
                    : `${cad(e.amount)}, ${cad(e.lifetimeLeft)} lifetime`,
                onDelete: () =>
                  void saveEdits(client, [{ op: "delete", kind: "roomEntry", id: e.id }]),
                deleteLabel: `Delete the room from ${fmtDate(e.asOf)}`,
              }))}
            />
          )}
        </RoomForm>
      )}
    </>
  );
}

interface PlanCardProps {
  plan: Plan;
  list: Room[];
  limit: Rooms["tfsaLimit"];
  canEdit: boolean;
  onUpdate: (whose: Whose) => void;
}

function PlanCard({ plan, list, limit, canEdit, onUpdate }: PlanCardProps) {
  const { label, about, help } = PLANS[plan];
  return (
    <section className="card" aria-labelledby={`room-${plan}`}>
      <header className="card-header">
        <div>
          <h2 id={`room-${plan}`}>{label}</h2>
          <p>
            {limit && `The ${limit.year} limit is ${cad(limit.amount)}. `}
            {about}
          </p>
        </div>
        <Tip label={`How ${label} room works`} className="help-btn" iconSize={16}>
          {help.map(({ title, text }) => (
            <span key={title} className="tip-row">
              <strong>{title}</strong> {text}
            </span>
          ))}
        </Tip>
      </header>
      <div className="room-list">
        {list.map((room) => (
          <PersonRoom
            key={roomKey(room)}
            room={room}
            canEdit={canEdit}
            onUpdate={() => onUpdate(room)}
          />
        ))}
      </div>
    </section>
  );
}
