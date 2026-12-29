import { recordsForReview } from "@moneymap/client/data/client";
import { describeCommit, reviewHelp, waitingForReview } from "@moneymap/client/data/review";
import { useRef, useState } from "react";
import { Dialog } from "../ui/Dialog";
import { focusIfLost } from "../ui/focus";
import { useHousehold, useHouseholdState } from "./household";

export function ReviewChanges() {
  const { client, people } = useHousehold();
  const opener = useRef<HTMLButtonElement>(null);
  const returnFocus = () => opener.current ?? document.getElementById("main");
  const review = useHouseholdState((s) => s.review);
  const [position, show] = useState(-1);
  const offline = useHouseholdState((s) => s.status !== "live");
  const [abandon, setAbandon] = useState<string | null>(null);
  const commit = review[position];
  const records = useHouseholdState((s) => commit && recordsForReview(s));
  if (abandon && (!offline || abandon !== commit?.commitId)) setAbandon(null);
  if (!review.length) return null;
  const close = () => show(-1);
  const removed = () => {
    close();
    // The last removal unmounts the button React Aria saved when the dialog opened.
    if (review.length === 1) requestAnimationFrame(() => focusIfLost(returnFocus()));
  };
  return (
    <div className="callout callout-neutral" role="status">
      <button ref={opener} type="button" className="link" onClick={() => show(0)}>
        Review unconfirmed changes ({review.length})
      </button>
      {commit &&
        (offline && abandon === commit.commitId ? (
          <Dialog
            returnFocus={returnFocus}
            key={`abandon-${commit.commitId}`}
            title="Discard without checking the server?"
            description="This tab has the only local copy. The server may never have received this save. Discarding it is permanent and won’t change any server records."
            submitLabel="Discard permanently"
            cancelLabel="Go back"
            isDanger
            onSubmit={() => {
              if (client.abandonReviewed(commit.commitId)) removed();
            }}
            onClose={() => setAbandon(null)}
          >
            <p style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
              {describeCommit(commit, null, people)}
            </p>
          </Dialog>
        ) : (
          <Dialog
            returnFocus={returnFocus}
            key={commit.commitId}
            title="Unconfirmed changes"
            description={`${reviewHelp} This copy is lost if you close or reload this tab.`}
            submitLabel={offline ? undefined : "Remove this local copy"}
            isWaiting={!records}
            cancelLabel="Keep in this tab"
            isDanger
            onSubmit={() => {
              if (client.discardReviewed(commit.commitId)) removed();
            }}
            onClose={close}
          >
            <div
              className="form-stack"
              style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}
            >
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
              <p>{describeCommit(commit, records ?? null, people)}</p>
              {offline && (
                <button className="link" type="button" onClick={() => setAbandon(commit.commitId)}>
                  Discard without comparing…
                </button>
              )}
            </div>
          </Dialog>
        ))}
    </div>
  );
}
