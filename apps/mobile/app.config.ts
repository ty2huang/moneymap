import type { ExpoConfig } from "expo/config";
import { AndroidConfig, withAndroidStyles } from "expo/config-plugins";

// MONEYMAP_CLOUD is where the web app and the cloud are, such as "https://moneymap.example.com". It isn't in the
// repository, because the address names a person.
const cloud = process.env.MONEYMAP_CLOUD ?? "http://localhost:5174";
// Each edition has an id of its own, so that both can be on one phone. The cloud only signs in apps with these ids, see
// apps/cloud/src/phoneSignIn.ts.
const isStaging = process.env.MONEYMAP_EDITION !== "release";
const id = `io.github.ty2huang.moneymap${isStaging ? ".staging" : ""}`;
const color = isStaging ? "#5b3fa8" : "#0f6b62";
const icons = `./assets/${isStaging ? "staging" : "release"}`;
// Stores and phones only take a build over one with a lower number.
const build = Number(process.env.MONEYMAP_BUILD ?? 1);
// Only the clouds that run on a computer for development and tests have no HTTPS.
const isPlain = cloud.startsWith("http:");

const config: ExpoConfig = {
  name: isStaging ? "MoneyMap Staging" : "MoneyMap",
  slug: "moneymap",
  version: "0.1.0",
  scheme: id,
  orientation: "portrait",
  userInterfaceStyle: "light",
  icon: `${icons}/icon.png`,
  primaryColor: "#0f6b62",
  ios: {
    bundleIdentifier: id,
    buildNumber: String(build),
    supportsTablet: false,
    // The app only uses encryption that needs no export papers: standard algorithms, for signing in and for a person's
    // own records.
    config: { usesNonExemptEncryption: false },
  },
  android: {
    package: id,
    versionCode: build,
    adaptiveIcon: {
      foregroundImage: "./assets/foreground.png",
      monochromeImage: "./assets/foreground.png",
      backgroundColor: color,
    },
    // Its records are on the home computer, and its keys can't be used on another phone.
    allowBackup: false,
    blockedPermissions: [
      "android.permission.READ_EXTERNAL_STORAGE",
      "android.permission.WRITE_EXTERNAL_STORAGE",
      "android.permission.SYSTEM_ALERT_WINDOW",
      "android.permission.VIBRATE",
    ],
  },
  plugins: [
    "expo-router",
    ["expo-secure-store", { faceIDPermission: false, configureAndroidBackup: false }],
    [
      "expo-splash-screen",
      { image: `${icons}/splash.png`, imageWidth: 96, backgroundColor: "#f5f6f8" },
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: isPlain } }],
    "expo-web-browser",
    "expo-status-bar",
    "@react-native-community/datetimepicker",
  ],
  extra: { cloud, id },
};

// Android's own dialogs, such as for picking a date, use the accent color.
export default withAndroidStyles(config, (styled) => {
  styled.modResults = AndroidConfig.Styles.assignStylesValue(styled.modResults, {
    add: true,
    parent: AndroidConfig.Styles.getAppThemeGroup(),
    name: "colorAccent",
    value: "@color/colorPrimary",
  });
  return styled;
});
