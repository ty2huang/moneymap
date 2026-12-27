import { canHaveLoan, equityShare, type Owed } from "@moneymap/client/assets/worth";
import { ASSET_TYPES, METHODS, type Worth } from "@moneymap/client/data/assets";
import type { Account, Asset } from "@moneymap/client/data/model";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { Delta } from "../ui/Delta";
import { Icon } from "../ui/Icon";

interface Props {
  asset: Asset;
  ownerName: string;
  worth: Worth | null;
  loan: Account | undefined;
  owed: Owed;
  home: Currency;
  // Left out for people who can't edit.
  onLinkLoan?: (() => void) | undefined;
  onOpenMenu: (anchor: Element) => void;
}

export function AssetCard(props: Props) {
  const { asset, ownerName, worth, loan, owed, home, onLinkLoan, onOpenMenu } = props;
  const { name, type, purchasePrice, purchasedOn, soldOn, soldPrice } = asset;
  const { label, icon } = ASSET_TYPES[type];
  const now = soldOn ? soldPrice : (worth?.value ?? null);
  const inHome = (cents: number) => money(cents, home);
  return (
    <article className={`card asset-card ${soldOn ? "is-sold" : ""}`} aria-label={name}>
      <header className="asset-head">
        <span className={`asset-icon tone-${type}`}>
          <Icon name={icon} size={20} />
        </span>
        <div className="asset-title">
          <h3 title={name}>{name}</h3>
          <p>
            {label} · {ownerName}
            {soldOn && (
              <>
                {" "}
                · <span className="badge">Sold</span>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          className="icon-btn"
          data-menu-for={asset.id}
          aria-label={`Actions for ${name}`}
          aria-haspopup="menu"
          onClick={(e) => onOpenMenu(e.currentTarget)}
        >
          <Icon name="more" />
        </button>
      </header>
      <div className="asset-value">
        <span className="label">{soldOn ? "Sold for" : "Current value"}</span>
        <strong>{now === null ? "—" : inHome(now)}</strong>
        <span className="muted">
          {soldOn
            ? fmtDate(soldOn)
            : worth
              ? [METHODS[worth.method], worth.date && fmtDate(worth.date)]
                  .filter(Boolean)
                  .join(" · ")
              : "No value yet"}
        </span>
      </div>
      {asset.notes && <p className="asset-notes">{asset.notes}</p>}
      <dl className="asset-meta">
        <div>
          <dt>Purchased</dt>
          <dd>
            {purchasePrice === null ? "—" : inHome(purchasePrice)}
            {purchasedOn && (
              <span className="muted">
                {" "}
                · {fmtDate(purchasedOn, { month: "short", year: "numeric" })}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>{soldOn ? "Gain or loss" : "Change since purchase"}</dt>
          <dd>
            <Delta
              cents={now !== null && purchasePrice !== null ? now - purchasePrice : null}
              of={purchasePrice}
              currency={home}
            />
          </dd>
        </div>
      </dl>
      {!soldOn && loan && <Equity value={now} loan={loan} owed={owed} home={home} />}
      {!soldOn && !loan && canHaveLoan(asset) && onLinkLoan && (
        <button type="button" className="link-subtle" onClick={onLinkLoan}>
          <Icon name="link" size={14} /> Link a mortgage or loan to see equity
        </button>
      )}
    </article>
  );
}

interface EquityProps {
  value: number | null;
  loan: Account;
  owed: Owed;
  home: Currency;
}

function Equity({ value, loan, owed, home }: EquityProps) {
  if (value === null || owed == null) {
    let text = "Adding it up…";
    if (owed === null) text = "No exchange rate for the loan yet";
    else if (owed !== undefined) text = `${money(owed, home)} owed`;
    return (
      <div className="equity">
        <div className="equity-foot">
          <span>{text}</span>
          <span className="equity-loan" title={loan.name}>
            {loan.name}
          </span>
        </div>
      </div>
    );
  }
  const share = equityShare(value, owed);
  return (
    <div className="equity">
      <div className="equity-row">
        <span>Equity</span>
        <strong>{money(value - owed, home)}</strong>
      </div>
      <div className="equity-bar" aria-hidden="true">
        <span style={{ width: `${share * 100}%` }} />
      </div>
      <div className="equity-foot">
        <span>{percent(share, 0)} owned</span>
        <span className="equity-loan" title={loan.name}>
          {loan.name}
        </span>
        <span>{money(owed, home)} owed</span>
      </div>
    </div>
  );
}
