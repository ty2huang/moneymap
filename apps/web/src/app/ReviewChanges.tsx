import { recordsForReview } from "@moneymap/client/data/client";
import { describeCommit, reviewHelp, waitingForReview } from "@moneymap/client/data/review";
import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { useHousehold, useHouseholdState } from "./household";

export function ReviewChanges() {
  const { client } = useHousehold();
  const review = useHouseholdState((s) => s.review);
  const [position, show] = useState(-1);
  const offline = useHouseholdState((s) => s.status !== "live");
  const [abandon, setAbandon] = useState<string | null>(null);
  const commit = review[position];
  const records = useHouseholdState((s) => commit && recordsForReview(s));
  if (abandon && (!offline || abandon !== commit?.commitId)) setAbandon(null);
  if (!review.length) return null;
  const close = () => show(-1);
  if (commit && offline && abandon === commit.commitId) {
    return (
      <Dialog
        key={`abandon-${commit.commitId}`}
        title="Discard without checking the server?"
        description="This tab has the only local copy. The server may never have received this save. Discarding it is permanent and won’t change any server records."
        submitLabel="Discard permanently"
        cancelLabel="Go back"
        isDanger
        onSubmit={() => {
          if (client.abandonReviewed(commit.commitId)) close();
        }}
        onClose={() => setAbandon(null)}
      >
        <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {describeCommit(commit, null)}
        </p>
      </Dialog>
    );
  }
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
          submitLabel={offline ? undefined : "Remove this local copy"}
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
            {!records && <p role="status">{waitingForReview}</p>}
            <p>{describeCommit(commit, records ?? null)}</p>
            {offline && (
              <button className="link" type="button" onClick={() => setAbandon(commit.commitId)}>
                Discard without comparing…
              </button>
            )}
          </div>
        </Dialog>
      )}
    </div>
  );
}
