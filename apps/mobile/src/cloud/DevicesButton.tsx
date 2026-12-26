import { useState } from "react";
import { Button, ButtonRow } from "../ui/Button";
import { DevicesPage } from "./DevicesPage";
import { PageOver } from "./PageOver";

export function DevicesButton() {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <ButtonRow>
      <Button label="Your devices" look="ghost" onPress={() => setIsOpen(true)} />
      {isOpen && (
        <PageOver onBack={close}>
          <DevicesPage onBack={close} />
        </PageOver>
      )}
    </ButtonRow>
  );
}
