import { Screen } from "./Screen";

export const SecurityCode = ({ code, onBack }: { code: string; onBack: () => void }) => (
  <Screen title="Security code" onBack={onBack}>
    <p>If MoneyMap shows you a security code, check that it’s the same as this one.</p>
    <output className="security-code">{code}</output>
    <p>You only compare it. It isn’t a pairing code, and you never have to type it.</p>
  </Screen>
);
