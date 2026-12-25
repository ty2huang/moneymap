import type { Totals } from "@moneymap/client/data/reports";
import { OWED, OWNED, owedOf, ownedOf, type Part } from "@moneymap/client/data/totals";
import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "../ui/Delta";
import { usePointerTip } from "../ui/usePointerTip";

interface Props {
  totals: Totals;
  home: Currency;
}

export function Breakdown({ totals, home }: Props) {
  // Both bars are on one scale, so their lengths can be compared.
  const most = Math.max(ownedOf(totals), owedOf(totals));
  const side = { totals, home, most };
  return (
    <>
      <Side title="What you own" parts={OWNED} total={ownedOf(totals)} {...side} />
      <Side title="What you owe" parts={OWED} total={owedOf(totals)} {...side} />
      <div className="nw-result">
        <span>Net worth</span>
        <strong>{money(totals.netWorth, home, { whole: true })}</strong>
      </div>
    </>
  );
}

interface SideProps extends Props {
  title: string;
  parts: Part[];
  total: number;
  most: number;
}

function Side({ title, parts, totals, total, most, home }: SideProps) {
  const { tip, show, hide } = usePointerTip();
  const whole = (cents: number) => money(cents, home, { whole: true });
  const amounts = parts.map((part) => ({
    ...part,
    value: part.of(totals),
    color: `var(--series-${part.series})`,
  }));
  const shareText = (value: number) => {
    if (total <= 0) return "—";
    return value > 0 && value / total < 0.005 ? "<1%" : percent(value / total, 0);
  };
  return (
    <div className="bd-block">
      <div className="bd-head">
        <span className="bd-title">{title}</span>
        <span className="bd-total">{whole(total)}</span>
      </div>
      {/* The list below says the same. */}
      <div className="bd-track" aria-hidden="true">
        {total > 0 && (
          <div className="bd-bar" style={{ width: `${(total / most) * 100}%` }}>
            {amounts
              .filter(({ value }) => value > 0)
              .map(({ label, value, color }) => (
                // biome-ignore lint/a11y/noStaticElementInteractions: only for a tooltip, and the list below says the same
                <span
                  key={label}
                  className="bd-seg"
                  style={{ flex: `${value} 1 0`, background: color }}
                  onMouseMove={(e) =>
                    show({
                      x: e.clientX,
                      y: e.clientY,
                      content: (
                        <>
                          <strong>{label}</strong>
                          <br />
                          {whole(value)} · {percent(value / total)} of {title.toLowerCase()}
                        </>
                      ),
                    })
                  }
                  onMouseLeave={hide}
                />
              ))}
          </div>
        )}
      </div>
      <ul className="bd-legend">
        {amounts.map(({ label, value, color }) => (
          <li key={label} className={value ? "" : "is-zero"}>
            <span className="swatch" style={{ background: color }} />
            <span className="bd-label">{label}</span>
            <span className="bd-value">{whole(value)}</span>
            <span className="bd-pct">{shareText(value)}</span>
          </li>
        ))}
      </ul>
      {tip}
    </div>
  );
}
