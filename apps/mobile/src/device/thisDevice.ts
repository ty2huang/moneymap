import { DeviceKind } from "@moneymap/contract/cloud";
import { Platform } from "react-native";

function model(): string {
  if (Platform.OS !== "android") return "iPhone";
  const { Brand, Model } = Platform.constants;
  const brand = Brand.charAt(0).toUpperCase() + Brand.slice(1);
  return Model.toLowerCase().startsWith(Brand.toLowerCase()) ? Model : `${brand} ${Model}`;
}

// The cloud refuses longer names.
export const LONGEST_NAME = 80;

// "App" tells it apart from a browser on the same phone.
export const thisDevice = {
  name: `App on ${model()}`.slice(0, LONGEST_NAME),
  kind: DeviceKind.PHONE,
};
