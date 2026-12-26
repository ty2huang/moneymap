import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { Gate } from "../cloud/Gate";
import { resumeSignIn } from "../cloud/googleSignIn";
import { queries } from "../device/queries";
import { colors } from "../ui/theme";
import { Toasts } from "../ui/toast";

// Expo Router only hides it once a screen of its own shows, and signing in comes before those.
void SplashScreen.preventAutoHideAsync();
resumeSignIn();

// Pages that aren't here open beside the one before them.
const FORMS = [
  "transaction-form/[id]",
  "transfer-form/[id]",
  "trade-form/[id]",
  "account-form/[id]",
  "price-form",
  "asset-form/[id]",
  "asset-value/[id]",
  "asset-sale/[id]",
  "room-form",
  "category-form/[id]",
  "links/[id]",
];
const form = { presentation: "fullScreenModal", gestureEnabled: false } as const;

export default function Root() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queries}>
        {/* Pages with a dark top have one of their own, and the last one counts. */}
        <StatusBar style="dark" />
        <View style={styles.app} onLayout={() => SplashScreen.hide()}>
          <Gate>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
              }}
            >
              {FORMS.map((name) => (
                <Stack.Screen key={name} name={name} options={form} />
              ))}
            </Stack>
          </Gate>
          <Toasts />
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ app: { flex: 1, backgroundColor: colors.background } });
