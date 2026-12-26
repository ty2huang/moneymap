import { BackHandler } from "react-native";

// For the ref of a page that isn't one of the router's, so that Android's back button goes back there and doesn't close
// the app.
export const onPhoneBack = (goBack: () => void) => () => {
  const watching = BackHandler.addEventListener("hardwareBackPress", () => {
    goBack();
    return true;
  });
  return () => watching.remove();
};
