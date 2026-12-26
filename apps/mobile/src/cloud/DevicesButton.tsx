import { useState } from "react";
import { Modal, Platform } from "react-native";
import { Button, ButtonRow } from "../ui/Button";
import { Toasts } from "../ui/toast";
import { DevicesPage } from "./DevicesPage";

// For while no household is open, when the router has no pages to go to.
export function DevicesButton() {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <ButtonRow>
      <Button label="Your devices" look="ghost" onPress={() => setIsOpen(true)} />
      {isOpen && (
        <Modal
          animationType="slide"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={close}
        >
          <DevicesPage onBack={close} />
          {/* Android puts this over the app's other windows, so the toasts in those are hidden. */}
          {Platform.OS === "android" && <Toasts />}
        </Modal>
      )}
    </ButtonRow>
  );
}
