import { canEditRecords } from "@moneymap/client/data/client";
import { fetchNetWorth } from "@moneymap/client/data/reports";
import { greeting, totalsNow } from "@moneymap/client/overview/summary";
import { useState } from "react";
import { AddAccount } from "../accounts/AddAccount";
import { useHomeCurrency, useHousehold, useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { useBalances, useReport } from "../app/useReport";
import { AddAsset } from "../assets/AddAsset";
import { Icon } from "../ui/Icon";
import { LeftOut } from "../ui/LeftOut";
import { Breakdown } from "./Breakdown";
import { GettingStarted } from "./GettingStarted";
import { MonthCard } from "./MonthCard";
import { NetWorthCard } from "./NetWorthCard";
import { RoomCard } from "./RoomCard";
import { ToSort } from "./ToSort";

export function OverviewPage() {
  const { me } = useHousehold();
  const canEdit = useHouseholdState(canEditRecords);
  const home = useHomeCurrency();
  // Asked first, because if the server gets stuck on net worth, it answers nothing after it.
  const balances = useBalances();
  const netWorth = useReport(["netWorth"], fetchNetWorth);
  const [adding, setAdding] = useState<"account" | "asset" | null>(null);
  const { totals, leftOut } = totalsNow(netWorth, balances);

  return (
    <>
      <PageHeader title={`${greeting()}, ${me.name.split(" ")[0]}`} canEdit={canEdit} stackActions>
        <button type="button" className="btn btn-secondary" onClick={() => setAdding("asset")}>
          <Icon name="plus" size={16} /> Add asset
        </button>
        <button type="button" className="btn btn-primary" onClick={() => setAdding("account")}>
          <Icon name="plus" size={16} /> Add account
        </button>
      </PageHeader>
      <LeftOut currencies={leftOut} what="Amounts" />
      <div className="overview">
        <div className="overview-row">
          <NetWorthCard worth={totals?.netWorth} netWorth={netWorth} home={home} />
          <MonthCard home={home} leftOut={leftOut} />
        </div>
        <ToSort />
        <div className="overview-row">
          <Breakdown totals={totals} home={home} />
          <RoomCard />
        </div>
        <GettingStarted />
      </div>
      {adding === "account" && <AddAccount onClose={() => setAdding(null)} />}
      {adding === "asset" && <AddAsset onClose={() => setAdding(null)} />}
    </>
  );
}
