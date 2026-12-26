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

const form = { presentation: "fullScreenModal", gestureEnabled: false } as const;

export default function Root() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queries}>
        <View style={styles.app} onLayout={() => SplashScreen.hide()}>
          <Gate>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: colors.background },
              }}
            >
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="devices" />
              <Stack.Screen name="transaction/[id]" options={form} />
              <Stack.Screen name="account/[id]" options={form} />
            </Stack>
          </Gate>
          <Toasts />
        </View>
        <StatusBar style="dark" />
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ app: { flex: 1, backgroundColor: colors.background } });
