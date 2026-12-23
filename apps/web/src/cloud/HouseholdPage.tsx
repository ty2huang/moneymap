import { use, useState } from "react";
import { HouseholdContext } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { Dialog, Field } from "../ui/Dialog";
import { mainButton } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { households, MAX_NAME } from "./api";
import { Card } from "./Card";
import { HomeComputer } from "./HomeComputer";
import { useHouseholdChange, useHouseholdDetails } from "./householdDetails";
import { InviteCard } from "./InviteCard";
import { JoinRequests } from "./JoinRequests";
import { onceSaved } from "./onceSaved";
import { People } from "./People";
import { RenameDialog } from "./RenameDialog";

const LOOK_EVERY_MS = 15_000;

export function HouseholdPage({ householdId, userId }: { householdId: string; userId: string }) {
  const { data: details } = useHouseholdDetails(householdId, { everyMs: LOOK_EVERY_MS });
  const { change } = useHouseholdChange(householdId);
  // Not there if the page is open while the household itself isn't.
  const client = use(HouseholdContext)?.client;
  const [open, setOpen] = useState<"rename" | "leave" | "delete" | null>(null);
  const close = () => setOpen(null);
  if (!details?.household) return null;

  const { name } = details.household;
  const isOwner = details.people.some((p) => p.userId === userId && p.role === "owner");
  const card = { householdId, details, isOwner };
  return (
    <>
      <PageHeader title="Household" subtitle={name} canEdit>
        {isOwner && (
          <button type="button" className="btn btn-secondary" onClick={() => setOpen("rename")}>
            <Icon name="pencil" size={16} /> Rename
          </button>
        )}
      </PageHeader>
      <div className="household-cards">
        {isOwner && <JoinRequests {...card} />}
        <People {...card} userId={userId} />
        {isOwner && <InviteCard {...card} />}
        <HomeComputer {...card} />
        <Card title="Leave" text="Your name stays on what you recorded.">
          <div className="card-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onceSaved(client, "leave", () => setOpen("leave"))}
            >
              Leave household
            </button>
            {isOwner && (
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => onceSaved(client, "delete it", () => setOpen("delete"))}
              >
                Delete household
              </button>
            )}
          </div>
        </Card>
      </div>
      {open === "rename" && (
        <RenameDialog
          title="Rename household"
          label="Household name"
          name={name}
          onSave={(next) =>
            change({ save: () => households.updateHousehold({ householdId, name: next }) })
          }
          onClose={close}
          returnFocus={mainButton}
        />
      )}
      {open === "leave" && (
        <Dialog
          title={`Leave ${name}?`}
          size="sm"
          submitLabel="Leave"
          isDanger
          onSubmit={() => {
            close();
            change({ save: () => households.leaveHousehold({ householdId }) });
          }}
          onClose={close}
        >
          <p className="confirm-text">
            You won’t see its records any more. To come back, you need an invite link again.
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
    </>
  );
}

interface DeleteDialogProps {
  name: string;
  onDelete: () => void;
  onClose: () => void;
}

function DeleteDialog({ name, onDelete, onClose }: DeleteDialogProps) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  return (
    <Dialog
      title={`Delete ${name}?`}
      submitLabel="Delete"
      isDanger
      onSubmit={() => {
        if (typed.trim() !== name) {
          setError("That isn’t the household’s name.");
          return;
        }
        onClose();
        onDelete();
      }}
      onClose={onClose}
    >
      <p className="confirm-text">
        Nobody in it can open it any more, and that can’t be undone. The records stay in a file on
        its home computer.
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
