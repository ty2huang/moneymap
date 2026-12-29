import { recordsForReview } from "@moneymap/client/data/client";
import { describeCommit, reviewHelp, waitingForReview } from "@moneymap/client/data/review";
import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { useHousehold, useHouseholdState } from "./household";

export function ReviewChanges() {
  const { client } = useHousehold();
  const review = useHouseholdState((s) => s.review);
  const [position, show] = useState(-1);
  const commit = review[position];
  const records = useHouseholdState((s) => commit && recordsForReview(s));
  if (!review.length) return null;
  const close = () => show(-1);
  return (
    <div className="callout callout-neutral" role="status">
      <button type="button" className="link" onClick={() => show(0)}>
        Review unconfirmed changes ({review.length})
      </button>
      {commit && (
        <Dialog
          key={commit.commitId}
          title="Unconfirmed changes"
          description={`${reviewHelp} This copy is lost if you close or reload this tab.`}
          submitLabel="Remove this local copy"
          isWaiting={!records}
          cancelLabel="Keep in this tab"
          isDanger
          onSubmit={() => {
            if (client.discardReviewed(commit.commitId)) close();
          }}
          onClose={close}
        >
          <div className="form-stack" style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
            {review.length > 1 && (
              <div className="toolbar">
                <button
                  type="button"
                  className="link"
                  disabled={!position}
                  onClick={() => show(position - 1)}
                >
                  Previous
                </button>
                <span>
                  Save {position + 1} of {review.length}
                </span>
                <button
                  type="button"
                  className="link"
                  disabled={position + 1 === review.length}
                  onClick={() => show(position + 1)}
                >
                  Next
                </button>
              </div>
            )}
            <p>{records ? describeCommit(commit, records) : waitingForReview}</p>
          </div>
        </Dialog>
      )}
    </div>
  );
}
