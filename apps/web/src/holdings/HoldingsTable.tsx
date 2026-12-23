import type { Account } from "../data/model";
import type { Holding } from "../data/reports";
import { fmtDate } from "../lib/dates";
import { money } from "../lib/money";
import { priceText, roundedPrice, sharesText } from "../lib/shares";
import { Icon } from "../ui/Icon";

interface Props {
  account: Account;
  holdings: Holding[];
  // Undefined until the server has worked them out.
  cash: number | undefined;
  total: number | undefined;
  onOpenMenu: (holding: Holding, anchor: Element) => void;
}

export const holdingKey = (h: Holding) => [h.accountId, h.exchange, h.symbol].join("\n");

const share = (part: number, whole: number | undefined) =>
  whole && whole > 0 ? `${((part / whole) * 100).toFixed(1)}%` : "";

export function HoldingsTable({ account, holdings, cash, total, onOpenMenu }: Props) {
  const { currency } = account;
  const inOrder = [...holdings].sort((a, b) => (b.value ?? 0) - (a.value ?? 0));
  const hasUnpriced = holdings.some((h) => h.price === null);
  return (
    <div className="table-wrap">
      <table className="table holdings-table">
        <thead>
          <tr>
            <th>Symbol</th>
            <th className="num hide-sm">Shares</th>
            <th className="num hide-md">Average cost</th>
            <th className="num hide-sm">Price</th>
            <th className="num">Value</th>
            <th className="num hide-sm">Gain</th>
            <th className="num hide-md">Of account</th>
            <th className="col-actions">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {inOrder.map((h) => (
            <tr key={holdingKey(h)}>
              <td>
                <div className="acct-name">
                  <span className="name-text">{h.symbol}</span>
                  {h.isMissingTrades && (
                    <span
                      className="badge badge-warning"
                      title="More were sold than bought, so a purchase is missing"
                    >
                      Missing a buy
                    </span>
                  )}
                  {h.shares < 0 && !h.isMissingTrades && <span className="badge">Short</span>}
                </div>
                <div className="acct-sub">{h.exchange}</div>
                <div className="acct-sub show-sm">
                  {sharesText(h.shares)}
                  {h.price !== null && ` at ${priceText(h.price, currency)}`}
                </div>
              </td>
              <td className="num hide-sm">{sharesText(h.shares)}</td>
              <td className="num hide-md">
                {h.averagePrice === null ? (
                  <span className="muted" title="A trade has no price">
                    Unknown
                  </span>
                ) : (
                  priceText(roundedPrice(h.averagePrice), currency)
                )}
              </td>
              <td className="num hide-sm">
                {h.price === null ? (
                  <span className="cell-need">No price</span>
                ) : (
                  priceText(h.price, currency)
                )}
                {h.priceFrom && (
                  <div className="acct-sub">
                    {h.priceFrom.what === "trade" ? "Trade on " : ""}
                    {fmtDate(h.priceFrom.date)}
                  </div>
                )}
              </td>
              <td className="num">
                <div className="balance">{h.value === null ? "—" : money(h.value, currency)}</div>
                <div className="show-sm">
                  <Gain holding={h} account={account} />
                </div>
              </td>
              <td className="num hide-sm">
                <Gain holding={h} account={account} />
              </td>
              <td className="num hide-md">{h.value === null ? "" : share(h.value, total)}</td>
              <td className="col-actions">
                <button
                  type="button"
                  className="icon-btn"
                  data-menu-for={holdingKey(h)}
                  aria-label={`Actions for ${h.symbol}`}
                  aria-haspopup="menu"
                  onClick={(e) => onOpenMenu(h, e.currentTarget)}
                >
                  <Icon name="more" />
                </button>
              </td>
            </tr>
          ))}
          <tr>
            <td>
              <div className="acct-name">Cash</div>
              {hasUnpriced && <div className="acct-sub">Includes shares without a price</div>}
            </td>
            <td className="hide-sm" />
            <td className="hide-md" />
            <td className="hide-sm" />
            <td className="num">
              <div className="balance">{cash === undefined ? "…" : money(cash, currency)}</div>
            </td>
            <td className="hide-sm" />
            <td className="num hide-md">{cash === undefined ? "" : share(cash, total)}</td>
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Gain({ holding, account }: { holding: Holding; account: Account }) {
  const { gain, value } = holding;
  if (gain === null || value === null) return <span className="muted">—</span>;
  const cost = Math.abs(value - gain);
  return (
    <>
      <div className={gain > 0 ? "is-in" : gain < 0 ? "is-loss" : ""}>
        {money(gain, account.currency, { signed: true })}
      </div>
      {cost > 0 && (
        <div className="acct-sub">
          {gain < 0 ? "−" : "+"}
          {((Math.abs(gain) / cost) * 100).toFixed(1)}%
        </div>
      )}
    </>
  );
}
