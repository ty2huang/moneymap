import { useRouter } from "expo-router";
import { DevicesPage } from "../cloud/DevicesPage";

export default function Devices() {
  const router = useRouter();
  return <DevicesPage onBack={() => router.back()} />;
}
