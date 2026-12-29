import { recordsForReview } from "@moneymap/client/data/client";
import { describeCommit, reviewHelp, waitingForReview } from "@moneymap/client/data/review";
import { use, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { type Household, HouseholdContext } from "./household";

// Says so while the home server can't be reached.
export function Connection() {
  const household = use(HouseholdContext);
  return household && <Bar client={household.client} people={household.people} />;
}

function Bar({ client, people }: Pick<Household, "client" | "people">) {
  const isDown = useStore(client.store, (s) => s.status !== "live");
  const unsaved = useStore(client.store, (s) => s.unsaved - s.review.length);
  const review = useStore(client.store, (s) => s.review);
  const [position, show] = useState(-1);
  const commit = review[position];
  const records = useStore(client.store, (s) => commit && recordsForReview(s));
  if (!isDown && !review.length) return null;
  const changes = `${unsaved} change${unsaved === 1 ? "" : "s"}`;
  return (
    <View style={styles.bar}>
      {isDown && (
        <Txt look="small" color={colors.warning} accessibilityLiveRegion="polite">
          {unsaved ? `Reconnecting. ${changes} not confirmed yet` : "Reconnecting… View only"}
        </Txt>
      )}
      {review.length > 0 && (
        <TextLink label={`Review unconfirmed changes (${review.length})`} onPress={() => show(0)} />
      )}
      {commit && (
        <Sheet title="Unconfirmed changes" onClose={() => show(-1)}>
          <SheetBody key={commit.commitId}>
            <Txt>{reviewHelp}</Txt>
            {review.length > 1 && (
              <ButtonRow>
                <TextLink
                  label="Previous"
                  isDisabled={!position}
                  onPress={() => show(position - 1)}
                />
                <Txt>
                  Save {position + 1} of {review.length}
                </Txt>
                <TextLink
                  label="Next"
                  isDisabled={position + 1 === review.length}
                  onPress={() => show(position + 1)}
                />
              </ButtonRow>
            )}
            <Txt selectable>
              {records ? describeCommit(commit, records, people) : waitingForReview}
            </Txt>
            <Button label="Keep for later" onPress={() => show(-1)} />
            <Button
              label="Remove this local copy"
              isDisabled={!records}
              look="danger"
              onPress={() => {
                if (client.discardReviewed(commit.commitId)) show(-1);
              }}
            />
          </SheetBody>
        </Sheet>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingVertical: 6, alignItems: "center", backgroundColor: colors.warningSoft },
});
