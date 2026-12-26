import { StatusBar } from "expo-status-bar";
import type { ReactNode } from "react";
import { Modal, Platform } from "react-native";
import { Toasts } from "../ui/toast";

interface Props {
  onBack: () => void;
  children: ReactNode;
}

// For while no household is open, when the router has no pages to go to.
export const PageOver = ({ onBack, children }: Props) => (
  <Modal
    animationType="slide"
    statusBarTranslucent
    navigationBarTranslucent
    onRequestClose={onBack}
  >
    <StatusBar style="dark" />
    {children}
    {/* Android puts this over the app's other windows, so the toasts in those are hidden. */}
    {Platform.OS === "android" && <Toasts />}
  </Modal>
);
