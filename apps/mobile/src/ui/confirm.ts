import { Alert, Platform } from "react-native";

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
