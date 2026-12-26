import { ASSET_TYPES } from "@moneymap/client/data/assets";
import type { AssetType } from "@moneymap/client/data/model";
import { Tile } from "../ui/Card";
import { BLUE, type Hue, PINK, PLAIN, SLATE, TEAL } from "../ui/hues";

const HUES: Record<AssetType, Hue> = {
  realEstate: TEAL,
  vehicle: BLUE,
  valuables: PINK,
  business: SLATE,
  other: PLAIN,
};

export const AssetTile = ({ type }: { type: AssetType }) => (
  <Tile icon={ASSET_TYPES[type].icon} hue={HUES[type]} size={44} />
);
