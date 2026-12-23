import { Owner } from "../app/Owner";
import { ASSET_TYPES, METHODS, type Worth } from "../data/assets";
import type { Account, Asset } from "../data/model";
import { fmtDate } from "../lib/dates";
import { type Currency, money } from "../lib/money";
import { Icon } from "../ui/Icon";

interface Props {
  asset: Asset;
  worth: Worth | null;
  loan: Account | undefined;
  // Null without an exchange rate, and undefined until the server has worked it out.
  owed: number | null | undefined;
  home: Currency;
  onOpenMenu: (anchor: Element) => void;
}

export function AssetCard({ asset, worth, loan, owed, home, onOpenMenu }: Props) {
  const { purchasePrice, purchasedOn, soldOn, soldPrice } = asset;
  const now = soldOn ? soldPrice : (worth?.value ?? null);
  const change = now !== null && purchasePrice !== null ? now - purchasePrice : null;
  const equity = now !== null && owed != null ? now - owed : null;
  const percent = equity !== null && now ? Math.min(100, Math.max(0, (equity / now) * 100)) : 0;
  return (
    <article className={`card asset-card ${soldOn ? "is-sold" : ""}`} aria-label={asset.name}>
      <header>
        <span className="group-icon">
          <Icon name={ASSET_TYPES[asset.type].icon} size={16} />
        </span>
        <div className="acct-text">
          <h3>{asset.name}</h3>
          <span className="muted">{ASSET_TYPES[asset.type].label}</span>
        </div>
        <Owner userId={asset.ownerId} />
        <button
          type="button"
          className="icon-btn"
          data-menu-for={asset.id}
          aria-label={`Actions for ${asset.name}`}
          aria-haspopup="menu"
          onClick={(e) => onOpenMenu(e.currentTarget)}
        >
          <Icon name="more" />
        </button>
      </header>
      <div className="asset-value">
        <strong>{now === null ? "No value yet" : money(now, home)}</strong>
        <span className="muted">
          {soldOn
            ? `Sold on ${fmtDate(soldOn)}`
            : worth &&
              [METHODS[worth.method], worth.date && fmtDate(worth.date)].filter(Boolean).join(", ")}
        </span>
      </div>
      {loan && !soldOn && (
        <div className="asset-loan">
          <div className="equity-bar">
            <span style={{ width: `${percent}%` }} />
          </div>
          <div className="asset-facts">
            {equity !== null && <span>{money(equity, home)} is yours</span>}
            <span className="muted">
              {owed == null ? "Owed" : `${money(owed, home)} owed`} on {loan.name}
            </span>
          </div>
        </div>
      )}
      {(purchasePrice !== null || purchasedOn) && (
        <footer className="asset-facts">
          <span className="muted">
            Bought{purchasePrice !== null && ` for ${money(purchasePrice, home)}`}
            {purchasedOn && ` on ${fmtDate(purchasedOn)}`}
          </span>
          {change !== null && change !== 0 && (
            <span className={change > 0 ? "is-in" : "is-loss"}>
              {money(change, home, { signed: true })}
            </span>
          )}
        </footer>
      )}
      {asset.notes && <p className="asset-notes">{asset.notes}</p>}
    </article>
  );
}
