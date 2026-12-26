import { use, useState } from "react";
import { HouseholdContext, useSettings } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { Dialog, Field } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { households, MAX_NAME } from "./api";
import { Card } from "./Card";
import { HomeComputer } from "./HomeComputer";
import { otherOwners, useHouseholdChange, useHouseholdDetails } from "./householdDetails";
import { InviteCard } from "./InviteCard";
import { JoinRequests } from "./JoinRequests";
import { Members } from "./Members";
import { onceSaved } from "./onceSaved";
import { RenameDialog } from "./RenameDialog";

// Not the cloud's, which is out of date after restoring another household's backup.
function MainCurrency() {
  const settings = useSettings();
  return settings && ` · Totals in ${settings.currency}`;
}

export function HouseholdPage({ householdId, userId }: { householdId: string; userId: string }) {
  const { data: details } = useHouseholdDetails(householdId, { isWatched: true });
  const { change } = useHouseholdChange(householdId);
  // Not there if the page is open while the household itself isn't.
  const client = use(HouseholdContext)?.client;
  const [open, setOpen] = useState<"rename" | "leave" | "delete" | null>(null);
  const close = () => setOpen(null);
  if (!details?.household) return null;

  const { name } = details.household;
  const members = details.people.filter(({ hasLeft }) => !hasLeft);
  const isOwner = members.some((p) => p.userId === userId && p.role === "owner");
  const isOnly = members.length === 1;
  const others = otherOwners(details, userId);
  const isLastOwner = isOwner && !others.letIn;
  const card = { householdId, details, isOwner };
  return (
    <div className="hh-page">
      <PageHeader
        title={name}
        subtitle={
          <>
            {members.length} member{!isOnly && "s"}
            {client && <MainCurrency />}
          </>
        }
        canEdit
      >
        {isOwner && (
          <button type="button" className="btn btn-secondary" onClick={() => setOpen("rename")}>
            <Icon name="pencil" size={16} /> Rename
          </button>
        )}
      </PageHeader>
      <div className="stack">
        {isOwner && <JoinRequests {...card} />}
        <Members {...card} userId={userId} />
        {isOwner && <InviteCard {...card} />}
        <HomeComputer {...card} />
        <Card title="Leave or delete" className="danger-card">
          <div className="danger-row">
            <div>
              <strong>Leave household</strong>
              <p>
                {isOnly
                  ? "You’re the only member. Delete the household instead."
                  : isLastOwner
                    ? !others.all
                      ? "You’re the only owner. Make someone else an owner first."
                      : "The other owners can’t get in now. Let one of them back in first."
                    : "To come back, you’d need a new invite link."}
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              aria-label="Leave household"
              disabled={isOnly || isLastOwner}
              onClick={() => onceSaved("leave", () => setOpen("leave"))}
            >
              Leave
            </button>
          </div>
          {isOwner && (
            <div className="danger-row">
              <div>
                <strong>Delete household</strong>
                <p>
                  Nobody can open it any more, and that can’t be undone. Its records stay in a file
                  on its computer.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-danger-outline btn-sm"
                aria-label="Delete household"
                onClick={() => onceSaved("delete it", () => setOpen("delete"))}
              >
                Delete
              </button>
            </div>
          )}
        </Card>
      </div>
      {open === "rename" && (
        <RenameDialog
          title="Rename household"
          label="Household name"
          name={name}
          onSave={(next) =>
            change({
              save: () => households.updateHousehold({ householdId, name: next }),
              done: "Household renamed",
            })
          }
          onClose={close}
        />
      )}
      {open === "leave" && (
        <Dialog
          title={`Leave ${name}?`}
          size="sm"
          submitLabel="Leave household"
          isDanger
          onSubmit={() => {
            close();
            change({ save: () => households.leaveHousehold({ householdId }) });
          }}
          onClose={close}
        >
          <p className="confirm-text">
            You’ll lose access to its accounts and assets. To come back, you’d need a new invite
            link from an owner.
          </p>
        </Dialog>
      )}
      {open === "delete" && (
        <DeleteDialog
          name={name}
          onDelete={() =>
            change({ save: () => households.deleteHousehold({ householdId, confirmName: name }) })
          }
          onClose={close}
        />
      )}
    </div>
  );
}

interface DeleteDialogProps {
  name: string;
  onDelete: () => void;
  onClose: () => void;
}

export function DeleteDialog({ name, onDelete, onClose }: DeleteDialogProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  return (
    <Dialog
      title={`Delete ${name}?`}
      size="sm"
      submitLabel="Delete household"
      isDanger
      onSubmit={() => {
        if (typed.trim() !== name) {
          setError("The name doesn’t match.");
          return;
        }
        onClose();
        onDelete();
      }}
      onClose={onClose}
    >
      <p className="confirm-text">
        Nobody in it can open it any more, and that can’t be undone. Its records stay in a file on
        its computer.
      </p>
      <Field label={`Type “${name}” to confirm`} error={error}>
        {(field) => (
          <input
            {...field}
            className="input"
            autoComplete="off"
            maxLength={MAX_NAME}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError(undefined);
            }}
          />
        )}
      </Field>
    </Dialog>
  );
}
