import { Outside } from "../app/OpenHousehold";

export const Opening = ({ isLate }: { isLate: boolean }) => (
  <Outside>
    <h2 role="status">{isLate ? "Can’t reach MoneyMap" : "Opening MoneyMap…"}</h2>
    {isLate && <p>Check your internet connection. This page opens as soon as it’s back.</p>}
  </Outside>
);
