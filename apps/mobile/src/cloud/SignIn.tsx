import { Image, StyleSheet } from "react-native";
import { useStore } from "zustand";
import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { signInWithGoogle, signingIn } from "./googleSignIn";

const PROBLEMS = {
  refused:
    "You weren’t signed in. Try again, and choose an account that’s allowed to use MoneyMap.",
  "no-browser": "MoneyMap couldn’t open a browser to sign in with. Install one, such as Chrome.",
  "no-keychain": "This phone couldn’t keep you signed in. Restart it, then try again.",
  unreachable: "MoneyMap couldn’t be reached. Check your connection and try again.",
};

export function SignIn() {
  const { isBusy, problem } = useStore(signingIn);
  return (
    <Outside
      title="Your household’s money, mapped out together"
      text="Your records are kept on your household’s own computer. MoneyMap doesn’t store them."
    >
      <ButtonRow>
        <Button
          label={isBusy ? "Signing in…" : "Continue with Google"}
          look="secondary"
          image={<Image source={require("../../assets/google.png")} style={styles.logo} />}
          isDisabled={isBusy}
          onPress={() => void signInWithGoogle()}
        />
      </ButtonRow>
      {problem && (
        <Txt look="label" color={colors.danger} accessibilityLiveRegion="polite">
          {PROBLEMS[problem]}
        </Txt>
      )}
    </Outside>
  );
}

const styles = StyleSheet.create({ logo: { width: 20, height: 20 } });
