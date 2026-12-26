import { wayIn } from "@moneymap/client/cloud/deviceWords";
import { roleOf } from "@moneymap/client/cloud/members";
import type { Household } from "@moneymap/contract/cloud";
import { useState } from "react";
import { PlainList } from "../ui/PlainList";
import { households } from "./api";
import { CancelRequest } from "./CancelRequest";
import { DeleteDialog } from "./HouseholdPage";
import { useHouseholdChange } from "./householdDetails";
import { Step } from "./Step";

interface Props {
  lockedOut: Household[];
  waitingFor: Household[];
  onBack: (() => void) | undefined;
  onUseComputer: (household: Household) => void;
  onLink: () => void;
  onOther: () => void;
}

// For someone whose households' computers don't know this device.
export function BackIn(props: Props) {
  const { lockedOut, waitingFor, onBack, onUseComputer, onLink, onOther } = props;
  const [deleting, setDeleting] = useState<Household | null>(null);
  const isAsking = ({ id }: Household) => waitingFor.some((asked) => asked.id === id);
  const others = waitingFor.filter(({ id }) => !lockedOut.some((one) => one.id === id));
  return (
    <Step
      title="Get back in"
      text="Your records are safe on each household’s computer."
      onBack={onBack}
    >
      <PlainList className="card waiting-list">
        {[...lockedOut, ...others].map((household) => (
          <li key={household.id}>
            <span>
              <strong>{household.name}</strong>
              <small>
                {isAsking(household)
                  ? "Waiting for an owner to let you in"
                  : wayIn(household, "open")}
              </small>
            </span>
            {isAsking(household) ? (
              <CancelRequest household={household} />
            ) : (
              roleOf(household.myRole) === "owner" && (
                <div className="waiting-buttons">
                  {household.canDelete && (
                    <button
                      type="button"
                      className="btn btn-danger-outline btn-sm"
                      aria-label={`Delete ${household.name}`}
                      onClick={() => setDeleting(household)}
                    >
                      Delete…
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-label={`Use the computer of ${household.name}`}
                    onClick={() => onUseComputer(household)}
                  >
                    Use its computer
                  </button>
                </div>
              )
            )}
          </li>
        ))}
      </PlainList>
      {deleting && <Deleting household={deleting} onClose={() => setDeleting(null)} />}
      <button type="button" className="link" onClick={onLink}>
        Paste an invite link
      </button>
      {!onBack && (
        <button type="button" className="link" onClick={onOther}>
          Create another household
        </button>
      )}
    </Step>
  );
}

// For a sole owner whose computer is gone too, so that they aren't asked to get back in forever.
function Deleting({
  household: { id, name },
  onClose,
}: {
  household: Household;
  onClose: () => void;
}) {
  const { change } = useHouseholdChange(id);
  const save = () => households.deleteHousehold({ householdId: id, confirmName: name });
  return <DeleteDialog name={name} onDelete={() => change({ save })} onClose={onClose} />;
}
