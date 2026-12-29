import {
  describeCommit,
  recordsForReview,
  reviewHelp,
  waitingForReview,
} from "@moneymap/client/data/review";
import { use, useState } from "react";
import { StyleSheet, View } from "react-native";
import { useStore } from "zustand";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { type Household, HouseholdContext } from "./household";

// Says so while the home server can't be reached.
export function Connection() {
  const household = use(HouseholdContext);
  return household && <ConnectionBar client={household.client} people={household.people} />;
}

export function ConnectionBar({ client, people }: Pick<Household, "client" | "people">) {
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
            {!records && <Txt>{waitingForReview}</Txt>}
            <Txt selectable>{describeCommit(commit, records ?? null, people)}</Txt>
            <Button label="Keep for later" onPress={() => show(-1)} />
            <Button
              label={isDown ? "Discard without comparing…" : "Remove this local copy"}
              isDisabled={!isDown && !records}
              look="danger"
              onPress={() => {
                if (isDown) {
                  confirm({
                    title: "Discard without checking the server?",
                    text: "The server may never have received this save. Permanently removing this phone’s copy won’t change any server records.",
                    action: "Discard permanently",
                    isDanger: true,
                    onConfirm: () => {
                      if (client.abandonReviewed(commit.commitId)) show(-1);
                    },
                  });
                } else if (client.discardReviewed(commit.commitId)) show(-1);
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
