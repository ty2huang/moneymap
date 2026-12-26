import Constants from "expo-constants";

const config = Constants.expoConfig;
if (!config?.extra) throw new Error("The app was built without its settings");
const { cloud, id } = config.extra as { cloud: string; id: string };

export const CLOUD = cloud;
// For someone to type on another computer.
export const DOWNLOAD_PAGE = `${cloud.replace(/^https?:\/\//, "")}/download`;
// Also the scheme of the addresses that open this app.
export const APP_ID = id;
export const APP_VERSION = config.version ?? "";
