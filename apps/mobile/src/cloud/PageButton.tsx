import { type ReactNode, useState } from "react";
import { Modal, Platform } from "react-native";
import { Button, ButtonRow } from "../ui/Button";
import { Toasts } from "../ui/toast";

interface Props {
  label: string;
  page: (onBack: () => void) => ReactNode;
}

// For while no household is open, when the router has no pages to go to.
export function PageButton({ label, page }: Props) {
  const [isOpen, setIsOpen] = useState(false);
  const close = () => setIsOpen(false);
  return (
    <ButtonRow>
      <Button label={label} look="ghost" onPress={() => setIsOpen(true)} />
      {isOpen && (
        <Modal
          animationType="slide"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={close}
        >
          {page(close)}
          {/* Android puts this over the app's other windows, so the toasts in those are hidden. */}
          {Platform.OS === "android" && <Toasts />}
        </Modal>
      )}
    </ButtonRow>
  );
}
