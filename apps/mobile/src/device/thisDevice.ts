import { MAX_NAME } from "@moneymap/client/cloud/calls";
import { DeviceKind } from "@moneymap/contract/cloud";
import { Platform } from "react-native";

function model(): string {
  if (Platform.OS !== "android") return "iPhone";
  const { Brand, Model } = Platform.constants;
  const brand = Brand.charAt(0).toUpperCase() + Brand.slice(1);
  return Model.toLowerCase().startsWith(Brand.toLowerCase()) ? Model : `${brand} ${Model}`;
}

// "App" tells it apart from a browser on the same phone.
export const thisDevice = {
  name: `App on ${model()}`.slice(0, MAX_NAME),
  kind: DeviceKind.PHONE,
};
