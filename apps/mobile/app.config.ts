import { readFileSync } from "node:fs";
import type { ExpoConfig } from "expo/config";
import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidStyles,
  withAppBuildGradle,
} from "expo/config-plugins";

// Each edition has an id of its own, so that both can be on one phone. The cloud only signs in apps with these ids, see
// apps/cloud/src/phoneSignIn.ts.
const isStaging = process.env.MONEYMAP_EDITION !== "release";
// Where the web app and the cloud are, such as "https://moneymap.example.com". It isn't in the repository, because the
// address names a person.
const cloud = process.env.MONEYMAP_CLOUD ?? (isStaging ? "http://localhost:5173" : "");
if (!isStaging && !cloud.startsWith("https://")) {
  throw new Error("The real app needs MONEYMAP_CLOUD, with HTTPS");
}
const id = `io.github.ty2huang.moneymap${isStaging ? ".staging" : ""}`;
const color = isStaging ? "#5b3fa8" : "#0f6b62";
const icons = `./assets/${isStaging ? "staging" : "release"}`;
// Stores and phones only take a build over one with a lower number.
const build = Number(process.env.MONEYMAP_BUILD ?? 1);
// Only the clouds that run on a computer for development and tests have no HTTPS.
const isPlain = cloud.startsWith("http:");

const FONTS = Object.entries({ 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold" }).map(
  ([weight, name]) => ({
    weight: Number(weight),
    path: `./node_modules/@expo-google-fonts/figtree/${weight}${name}/Figtree_${weight}${name}.ttf`,
  }),
);

const config: ExpoConfig = {
  name: isStaging ? "MoneyMap Staging" : "MoneyMap",
  slug: "moneymap",
  // The web app, the cloud and this app are released together.
  version: readFileSync(`${__dirname}/../web/VERSION`, "utf8").trim(),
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
      { image: `${icons}/splash.png`, imageWidth: 96, backgroundColor: "#f1f5f3" },
    ],
    [
      "expo-font",
      {
        android: { fonts: [{ fontFamily: "Figtree", fontDefinitions: FONTS }] },
        // iOS finds them by the name inside the files, which is the same.
        ios: { fonts: FONTS.map(({ path }) => path) },
      },
    ],
    ["expo-build-properties", { android: { usesCleartextTraffic: isPlain } }],
    "expo-web-browser",
    "expo-status-bar",
    "@react-native-community/datetimepicker",
  ],
  extra: { cloud, id },
};

// Android's own dialogs, such as for picking a date, use the accent color.
const withAccentColor: ConfigPlugin = (app) =>
  withAndroidStyles(app, (styled) => {
    styled.modResults = AndroidConfig.Styles.assignStylesValue(styled.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: "colorAccent",
      value: "@color/colorPrimary",
    });
    return styled;
  });

// Expo signs every build with Android's debug key, which everyone has. That's fine for staging, but anyone could make an
// "update" to the real app, so scripts/sign.sh signs that one with a key of its own.
const withoutDebugKey: ConfigPlugin = (app) =>
  withAppBuildGradle(app, (built) => {
    const signed = /(\n {8}release \{[^}]*?)\n\s*signingConfig signingConfigs\.debug/;
    if (!signed.test(built.modResults.contents)) throw new Error("Expo signs builds another way");
    built.modResults.contents = built.modResults.contents.replace(signed, "$1");
    return built;
  });

export default withAccentColor(isStaging ? config : withoutDebugKey(config));
