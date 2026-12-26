import type { DeviceStore, KeptDevice } from "@moneymap/client/cloud/devices";
import { isSameKey } from "@moneymap/client/cloud/devices";
import { testKey } from "@moneymap/client/identity/testKeys";

// Tests change this.
export const kept: { device: KeptDevice | null; made: number } = { device: null, made: 100 };

export const deviceStore: DeviceStore = {
  get: async () => kept.device,
  async make(_, replaces) {
    const { device } = kept;
    if (!device || (replaces && isSameKey(device.key.publicKey, replaces.publicKey))) {
      kept.device = { key: testKey(++kept.made), trusted: null };
    }
    return kept.device as KeptDevice;
  },
  async trust(_, key, { id, newest }) {
    const { device } = kept;
    if (device && isSameKey(device.key.publicKey, key.publicKey)) {
      kept.device = { ...device, trusted: { id, newest } };
    }
  },
};
