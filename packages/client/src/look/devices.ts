import { DeviceKind } from "@moneymap/contract/cloud";

export const KIND_ICONS = {
  [DeviceKind.UNSPECIFIED]: "computer",
  [DeviceKind.COMPUTER]: "computer",
  [DeviceKind.PHONE]: "phone",
} as const;
