import { canEditRecords, type HouseholdClient } from "@moneymap/client/data/client";
import { Alert, Platform } from "react-native";
import { toast } from "./toast";

interface Question {
  title: string;
  text: string;
  // What the button to go ahead says, such as "Delete".
  action: string;
  isDanger?: boolean;
  onConfirm: () => void;
}

export function confirm({ title, text, action, isDanger = false, onConfirm }: Question) {
  if (Platform.OS === "web") {
    // React Native's own does nothing in browsers, where the app only runs during development.
    if (window.confirm(`${title}\n\n${text}`)) onConfirm();
    return;
  }
  Alert.alert(
    title,
    text,
    [
      { text: "Cancel", style: "cancel" },
      { text: action, style: isDanger ? "destructive" : "default", onPress: onConfirm },
    ],
    { cancelable: true },
  );
}

export function confirmEdit(client: HouseholdClient, question: Question) {
  const { epoch } = client.store.getState();
  confirm({
    ...question,
    onConfirm() {
      if (client.epoch !== epoch || !canEditRecords(client.store.getState())) {
        toast("Couldn’t make this change. Check the latest records and try again.", "bad");
        return;
      }
      question.onConfirm();
    },
  });
}
