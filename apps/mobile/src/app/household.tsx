import { useRouter } from "expo-router";
import { HouseholdPage } from "../cloud/HouseholdPage";
import { useHousehold, useHouseholdState } from "../household/household";
import { useShownAs } from "../household/page";

export default function Household() {
  useShownAs("household");
  const router = useRouter();
  const { id } = useHousehold();
  const unsaved = useHouseholdState((s) => s.unsaved);
  return <HouseholdPage householdId={id} unsaved={unsaved} onBack={() => router.back()} />;
}
