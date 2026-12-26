import { StatusBar } from "expo-status-bar";
import { Image, ScrollView, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg from "react-native-svg";
import { useStore } from "zustand";
import { Brand } from "../ui/Brand";
import { Button, ButtonRow } from "../ui/Button";
import { Contours } from "../ui/Contours";
import { Place, Trail } from "../ui/Trail";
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

const [WIDTH, HEIGHT] = [390, 844];
const HILLS = [
  { x: 330, y: 200, rings: 13, innermost: 22, gap: 34, seed: 0.4 },
  { x: 30, y: 780, rings: 9, innermost: 30, gap: 34, seed: 2.1 },
];

export function SignIn() {
  const { isBusy, problem } = useStore(signingIn);
  const { top, bottom } = useSafeAreaInsets();
  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <Contours width={WIDTH} height={HEIGHT} hills={HILLS} />
      <Svg
        style={StyleSheet.absoluteFill}
        width="100%"
        height="100%"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        pointerEvents="none"
      >
        <Trail d="M-10 452C50 440 84 398 140 384S238 352 254 300S296 226 330 200" width={4} />
        <Place x={330} y={200} size={8} />
      </Svg>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { paddingTop: top + 28, paddingBottom: bottom + 24 },
        ]}
      >
        <Brand size={44} />
        <View style={styles.words}>
          <Txt style={styles.title} accessibilityRole="header">
            Your household’s money, kept at home
          </Txt>
          <Txt color={colors.onDeep} style={styles.text}>
            Your records stay on your household’s own computer. This phone connects to it.
          </Txt>
          <ButtonRow>
            <Button
              label={isBusy ? "Signing in…" : "Continue with Google"}
              look="onDeep"
              image={<Image source={require("../../assets/google.png")} style={styles.logo} />}
              isDisabled={isBusy}
              onPress={() => void signInWithGoogle()}
            />
          </ButtonRow>
          {problem && (
            <Txt color={colors.trail} accessibilityLiveRegion="polite">
              {PROBLEMS[problem]}
            </Txt>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.deep },
  content: {
    flexGrow: 1,
    justifyContent: "space-between",
    gap: 40,
    paddingHorizontal: 24,
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },
  words: { gap: 14 },
  title: {
    fontSize: 38,
    lineHeight: 42,
    fontWeight: "700",
    letterSpacing: -1.1,
    color: "#ffffff",
  },
  text: { fontSize: 16.5, lineHeight: 24, marginBottom: 12 },
  logo: { width: 20, height: 20 },
});
