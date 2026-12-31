import type { Hill } from "@moneymap/client/look/contours";
import { Contours } from "../ui/Contours";

const HILLS: Hill[] = [{ x: 190, y: 50, rings: 8, innermost: 14, gap: 20, seed: 0.4 }];

// The same made-up household as in overview.webp.
const MONTH = [
  { label: "Came in", color: "var(--accent)", amount: "$8,211.37" },
  { label: "Went out", color: "#e8893b", amount: "$3,992.61" },
  { label: "Net", amount: "+$4,218.76" },
];
const OWNED = [
  { label: "Cash & deposits", color: "var(--series-1)", share: 20, amount: "$82,196.60" },
  { label: "Investments", color: "var(--series-2)", share: 16, amount: "$66,422.99" },
  { label: "Assets", color: "var(--series-3)", share: 64, amount: "$271,800.00" },
];

export const PhonePreview = () => (
  <div className="phone" role="img" aria-label="The overview on a phone, with made-up records">
    <div className="phone-top">
      <Contours width={230} height={240} hills={HILLS} />
      <div className="phone-household">
        The Lee Household <span className="phone-person">JL</span>
      </div>
      <div className="phone-label">Net worth</div>
      <div className="phone-worth">$263,133.04</div>
      <div className="phone-change">$82,257.85 since Sep 1, 2025</div>
      <svg viewBox="0 0 200 64" fill="none" aria-hidden="true">
        <path
          d="M-20 52C10 49 26 50 46 45S76 41 90 31 120 33 140 23s24-7 38-11"
          stroke="var(--gold)"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray=".1 7"
        />
        <circle cx="180" cy="11" r="9" fill="var(--gold)" fillOpacity=".28" />
        <circle cx="180" cy="11" r="4.5" fill="var(--gold)" />
      </svg>
    </div>
    <div className="phone-main">
      <strong>December</strong>
      <div className="phone-card phone-month">
        {MONTH.map(({ label, color, amount }) => (
          <div key={label}>
            <span className="phone-label">
              {color && <Dot color={color} />}
              {label}
            </span>
            <strong>{amount}</strong>
          </div>
        ))}
      </div>
      <strong>What you own and owe</strong>
      <div className="phone-card">
        <div className="phone-row">
          <strong>Own</strong> <strong>$420,419.59</strong>
        </div>
        <div className="phone-shares">
          {OWNED.map(({ label, color, share }) => (
            <span key={label} style={{ flexGrow: share, background: color }} />
          ))}
        </div>
        {OWNED.map(({ label, color, amount }) => (
          <div key={label} className="phone-row">
            <span>
              <Dot color={color} />
              {label}
            </span>
            <strong>{amount}</strong>
          </div>
        ))}
      </div>
    </div>
  </div>
);

const Dot = ({ color }: { color: string }) => (
  <span className="phone-dot" style={{ background: color }} />
);
