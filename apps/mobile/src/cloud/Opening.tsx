import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "../ui/Button";
import { Outside } from "../ui/Outside";

// Each try can take long, so this doesn't wait for more of them. A paused one waits for the phone to be online.
export const isLate = ({
  failureCount,
  fetchStatus,
}: Pick<UseQueryResult, "failureCount" | "fetchStatus">) =>
  failureCount >= 2 || fetchStatus === "paused";

interface OpeningProps {
  isLate: boolean;
  onSignOut: () => void;
}

export const Opening = ({ isLate, onSignOut }: OpeningProps) =>
  isLate ? (
    <Outside
      icon="alert"
      isOff
      title="Can’t reach MoneyMap"
      text="Check your internet connection. This page opens as soon as it’s back."
      footer={<Button label="Sign out" look="ghost" onPress={onSignOut} />}
    />
  ) : (
    <Outside title="Opening MoneyMap…" />
  );
