import { wayIn } from "@moneymap/client/cloud/deviceWords";
import { roleOf } from "@moneymap/client/cloud/members";
import type { Household } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { StyleSheet, View } from "react-native";
import { Button, ButtonRow, TextLink } from "../ui/Button";
import { confirm } from "../ui/confirm";
import { Txt } from "../ui/Txt";
import { card } from "../ui/theme";
import { toast } from "../ui/toast";
import { households } from "./api";
import { CancelRequest } from "./CancelRequest";
import { JoinForm } from "./JoinForm";
import { untilSignedOut } from "./session";
import { UseComputer } from "./UseComputer";
import { lookAtMe } from "./useDevices";

interface Step {
  key: string;
  title: string;
  text: string;
  content: ReactNode;
  // While it can't be left.
  isBusy: boolean;
  onBack?: () => void;
}

interface Props {
  lockedOut: readonly Household[];
  waitingFor: readonly Household[];
  onOpen: (householdId: string) => void;
  // Puts each step on a page or a sheet.
  frame: (step: Step) => ReactNode;
}

// For someone whose households' computers don't know this phone.
export function BackIn({ lockedOut, waitingFor, onOpen, frame }: Props) {
  const [step, setStep] = useState<"list" | "link" | { recovering: Household }>("list");
  const [isBusy, setIsBusy] = useState(false);
  const onBack = () => {
    if (!isBusy) setStep("list");
  };
  const back = (
    <ButtonRow>
      <Button label="Back" look="ghost" isDisabled={isBusy} onPress={onBack} />
    </ButtonRow>
  );
  if (step === "link") {
    return frame({
      key: "link",
      title: "Join a household",
      text: "Ask one of its owners for an invite link.",
      content: (
        <>
          <JoinForm onDone={() => setStep("list")} />
          {back}
        </>
      ),
      isBusy,
      onBack,
    });
  }
  if (step !== "list") {
    const { recovering } = step;
    return frame({
      key: "computer",
      title: `Go to ${recovering.name}’s computer`,
      text: "Only someone at that computer can let you back in.",
      content: (
        <>
          <UseComputer
            household={recovering}
            onBusy={setIsBusy}
            onLetIn={(isOpen) => {
              setStep("list");
              if (isOpen) onOpen(recovering.id);
            }}
          />
          {back}
        </>
      ),
      isBusy,
      onBack,
    });
  }

  const isAsking = ({ id }: Household) => waitingFor.some((asked) => asked.id === id);
  const others = waitingFor.filter(({ id }) => !lockedOut.some((one) => one.id === id));
  return frame({
    key: "list",
    title: "Get back in",
    text: "Your records are safe on each household’s computer.",
    content: (
      <>
        {[...lockedOut, ...others].map((household) => (
          <View key={household.id} style={[card, styles.household]}>
            <View>
              <Txt look="strong">{household.name}</Txt>
              <Txt look="small">
                {isAsking(household)
                  ? "Waiting for an owner to let you in"
                  : wayIn(household, "paste")}
              </Txt>
            </View>
            {isAsking(household) ? (
              <CancelRequest household={household} />
            ) : (
              roleOf(household.myRole) === "owner" && (
                <ButtonRow>
                  {household.canDelete && <DeleteHousehold household={household} />}
                  <Button
                    label="Use its computer"
                    look="secondary"
                    onPress={() => setStep({ recovering: household })}
                  />
                </ButtonRow>
              )
            )}
          </View>
        ))}
        <View style={styles.link}>
          <TextLink label="Paste an invite link" onPress={() => setStep("link")} />
        </View>
      </>
    ),
    isBusy: false,
  });
}

// For a sole owner whose computer is gone too, so that they aren't asked to get back in forever.
function DeleteHousehold({ household: { id, name } }: { household: Household }) {
  const deleting = useMutation({
    mutationFn: () => households.deleteHousehold({ householdId: id, confirmName: name }),
    onMutate: untilSignedOut,
    onError: (_error, _nothing, isSignedIn) =>
      isSignedIn?.() && toast(`${name} couldn’t be deleted. Try again.`, "bad"),
    onSettled: lookAtMe,
  });
  return (
    <Button
      label="Delete…"
      look="danger"
      isDisabled={deleting.isPending}
      onPress={() =>
        confirm({
          title: `Delete ${name}?`,
          text: "Nobody in it can open it any more, and that can’t be undone. Its records stay in a file on its computer.",
          action: "Delete household",
          isDanger: true,
          onConfirm: deleting.mutate,
        })
      }
    />
  );
}

const styles = StyleSheet.create({
  household: { padding: 14, gap: 12 },
  link: { alignItems: "center", paddingVertical: 4 },
});
