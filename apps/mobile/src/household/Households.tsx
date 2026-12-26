import { type ReactNode, useState } from "react";
import { BackIn } from "../cloud/BackIn";
import { JoinForm } from "../cloud/JoinForm";
import { useLinked } from "../cloud/useDevices";
import { Rows, Tile } from "../ui/Card";
import { TEAL } from "../ui/hues";
import { Icon } from "../ui/Icon";
import { Chevron, Row } from "../ui/Row";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { useHousehold } from "./household";

export function useHouseholdChoices() {
  const { others } = useHousehold();
  const { households, waitingFor } = useLinked();
  const lockedOut = households.filter(({ needsInvite }) => needsInvite);
  return { others, lockedOut, waitingFor, hasOthers: others.length + lockedOut.length > 0 };
}

// For going to another household.
export function Households({ onClose }: { onClose: () => void }) {
  const { name, switchTo } = useHousehold();
  const { others, lockedOut, waitingFor } = useHouseholdChoices();
  const [step, setStep] = useState<"list" | "join" | "back in">("list");
  const toList = () => setStep("list");

  if (step === "join") {
    return (
      <Sheet title="Join a household" onBack={toList} onClose={onClose}>
        <SheetBody>
          <Txt look="label">
            Paste the invite link that one of its owners sent you. An owner then lets you in.
          </Txt>
          <JoinForm onDone={onClose} />
        </SheetBody>
      </Sheet>
    );
  }
  if (step === "back in" && lockedOut.length > 0) {
    return (
      <BackIn
        lockedOut={lockedOut}
        waitingFor={waitingFor}
        onOpen={(id) => {
          onClose();
          switchTo(id);
        }}
        frame={({ title, text, content, isBusy, onBack }) => (
          <Sheet title={title} isBusy={isBusy} onBack={onBack ?? toList} onClose={onClose}>
            <SheetBody>
              <Txt look="label">{text}</Txt>
              {content}
            </SheetBody>
          </Sheet>
        )}
      />
    );
  }
  const home: ReactNode = <Tile icon="home" />;
  return (
    <Sheet title="Your households" onClose={onClose}>
      <SheetBody>
        <Rows>
          <Row
            image={<Tile icon="home" hue={TEAL} />}
            title={name}
            text="Open now"
            after={<Icon name="check" color={colors.accent} />}
          />
          {others.map(({ id, name }) => (
            <Row
              key={id}
              image={home}
              title={name}
              text="Switch to this household"
              after={<Chevron />}
              onPress={() => {
                onClose();
                switchTo(id);
              }}
            />
          ))}
          {lockedOut.map(({ id, name }) => (
            <Row
              key={id}
              image={home}
              title={name}
              text={
                waitingFor.some((asked) => asked.id === id)
                  ? "Waiting for an owner to let you in"
                  : "Get back in"
              }
              after={<Chevron />}
              onPress={() => setStep("back in")}
            />
          ))}
          <Row
            image={<Tile icon="key" />}
            title="Join a household"
            after={<Chevron />}
            onPress={() => setStep("join")}
          />
        </Rows>
      </SheetBody>
    </Sheet>
  );
}
