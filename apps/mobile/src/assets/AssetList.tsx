import { assetOrder, assetTotals, owedOn } from "@moneymap/client/assets/worth";
import type { Asset } from "@moneymap/client/data/model";
import { money } from "@moneymap/client/lib/money";
import { useRouter } from "expo-router";
import { useState } from "react";
import { StyleSheet, View } from "react-native";
import { HistorySheet } from "../history/History";
import {
  saveEdits,
  useBalances,
  useCanEdit,
  useHomeCurrency,
  useHousehold,
  useHouseholdState,
} from "../household/household";
import { Button, TextLink } from "../ui/Button";
import { Card, Empty } from "../ui/Card";
import { confirm, confirmEdit } from "../ui/confirm";
import { Fab } from "../ui/Fab";
import { ListPage } from "../ui/Page";
import { type Action, Actions, Chooser, Sheet, SheetBody } from "../ui/Sheet";
import { Sums } from "../ui/Sums";
import { Txt } from "../ui/Txt";
import { toast } from "../ui/toast";
import { AssetCard } from "./AssetCard";
import { hasLoans, loanOptions } from "./loans";
import { ValueHistory } from "./ValueHistory";

interface Open {
  what: "menu" | "loan" | "values" | "changes";
  id: string;
}

export function AssetList() {
  const router = useRouter();
  const { client } = useHousehold();
  const records = useHouseholdState((s) => s.records);
  const canEdit = useCanEdit();
  const home = useHomeCurrency();
  const balances = useBalances()?.accounts;
  const [isShowingSold, setIsShowingSold] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const add = () => router.navigate("/asset-form/new");

  const assets = [...records.asset.values()];
  const owned = assets.filter((a) => !a.soldOn);
  const soldCount = assets.length - owned.length;
  const shown = assets.filter((a) => isShowingSold || !a.soldOn).sort(assetOrder(records));
  const chosen = open && records.asset.get(open.id);
  if (!assets.length) {
    return (
      <ListPage>
        <Empty
          icon="home"
          title="No assets yet"
          text="Add your home, vehicles or anything else of value. Your net worth will include them."
        >
          {canEdit && <Button label="Add your first asset" icon="plus" onPress={add} />}
        </Empty>
      </ListPage>
    );
  }

  const { value, owed } = assetTotals(owned, records, balances);
  const inHome = (cents: number) => money(cents, home);
  const owedText = (of: (cents: number) => number) =>
    owed === undefined ? "…" : owed === null ? "Unknown" : inHome(of(owed));

  async function update(a: Asset, patch: Partial<Asset>, message: string) {
    if (await saveEdits(client, [{ op: "update", kind: "asset", id: a.id, patch }])) {
      toast(message);
    }
  }
  function linkLoan(a: Asset) {
    if (hasLoans(records.account.values())) setOpen({ what: "loan", id: a.id });
    else {
      confirm({
        title: "Add the loan first",
        text: "There are no loans in this household yet. Add the mortgage or loan as an account, then link it here.",
        action: "Add a loan",
        onConfirm: () =>
          router.navigate({
            pathname: "/account-form/[id]",
            params: { id: "new", type: "mortgage" },
          }),
      });
    }
  }
  return (
    <ListPage fab={canEdit && <Fab label="Add asset" onPress={add} />}>
      {owned.length > 0 && (
        <Sums
          sums={[
            { label: "Worth", texts: [inHome(value)] },
            { label: "Owed on them", texts: [owedText((cents) => cents)] },
            { label: "Yours", texts: [owedText((cents) => value - cents)] },
          ]}
        />
      )}
      {shown.map((asset) => (
        <AssetCard
          key={asset.id}
          asset={asset}
          loan={asset.loanId ? records.account.get(asset.loanId) : undefined}
          owed={owedOn(asset.loanId, balances)}
          home={home}
          onLinkLoan={canEdit ? () => linkLoan(asset) : undefined}
          onOpenMenu={() => setOpen({ what: "menu", id: asset.id })}
        />
      ))}
      {!shown.length && (
        <Card isPadded>
          <Txt look="label">Everything here has been sold.</Txt>
        </Card>
      )}
      {soldCount > 0 && (
        <View style={styles.sold}>
          <TextLink
            label={isShowingSold ? "Hide sold" : `Show sold (${soldCount})`}
            onPress={() => setIsShowingSold((now) => !now)}
          />
        </View>
      )}
      {open?.what === "menu" && chosen && (
        <Menu
          asset={chosen}
          onOpen={(what) => setOpen({ what, id: chosen.id })}
          onLinkLoan={() => linkLoan(chosen)}
          onUpdate={(patch, message) => void update(chosen, patch, message)}
          onClose={() => setOpen((now) => (now?.what === "menu" ? null : now))}
        />
      )}
      {open?.what === "loan" && chosen && (
        <Chooser
          title="Mortgage or loan"
          options={loanOptions(records.account.values(), chosen.loanId)}
          chosen={chosen.loanId ?? ""}
          onChoose={(loanId) =>
            void update(
              chosen,
              { loanId: loanId || null },
              loanId ? `Linked a loan to ${chosen.name}` : "Saved",
            )
          }
          onClose={close}
        />
      )}
      {open?.what === "values" && chosen && (
        <Sheet title={chosen.name} onClose={close}>
          <SheetBody>
            <ValueHistory asset={chosen} />
          </SheetBody>
        </Sheet>
      )}
      {open?.what === "changes" && chosen && (
        <HistorySheet what="asset" id={chosen.id} onClose={close} />
      )}
    </ListPage>
  );
}

interface MenuProps {
  asset: Asset;
  onOpen: (what: Open["what"]) => void;
  onLinkLoan: () => void;
  onUpdate: (patch: Partial<Asset>, message: string) => void;
  onClose: () => void;
}

function Menu({ asset: a, onOpen, onLinkLoan, onUpdate, onClose }: MenuProps) {
  const router = useRouter();
  const { client } = useHousehold();
  const canEdit = useCanEdit();
  const params = { id: a.id };
  async function remove() {
    if (await saveEdits(client, [{ op: "delete", kind: "asset", id: a.id }])) {
      toast(`Deleted ${a.name}`);
    }
  }
  const looking: Action[] = [
    { label: "Values over time", icon: "clock", onPress: () => onOpen("values") },
    { label: "Change history", icon: "history", onPress: () => onOpen("changes") },
  ];
  const edit: Action = {
    label: "Edit details",
    icon: "pencil",
    onPress: () => router.navigate({ pathname: "/asset-form/[id]", params }),
  };
  const changing: Action[] = a.soldOn
    ? [
        {
          label: "Restore to active",
          icon: "rotate",
          onPress: () => onUpdate({ soldOn: null, soldPrice: null }, `Restored ${a.name}`),
        },
        edit,
      ]
    : [
        {
          label: "Update value",
          icon: "refresh",
          onPress: () => router.navigate({ pathname: "/asset-value/[id]", params }),
        },
        edit,
        { label: a.loanId ? "Change its loan" : "Link a loan", icon: "link", onPress: onLinkLoan },
        {
          label: "Mark as sold",
          icon: "sold",
          onPress: () => router.navigate({ pathname: "/asset-sale/[id]", params }),
        },
      ];
  const deleting: Action = {
    label: "Delete",
    icon: "trash",
    isDanger: true,
    onPress: () =>
      confirmEdit(client, {
        title: `Delete ${a.name}?`,
        text: "This permanently removes the asset and its values, also from your past net worth. If you sold it, “Mark as sold” keeps the record instead.",
        action: "Delete",
        isDanger: true,
        onConfirm: () => void remove(),
      }),
  };
  return (
    <Actions
      title={a.name}
      actions={canEdit ? [...changing, ...looking, deleting] : looking}
      onClose={onClose}
    />
  );
}

const styles = StyleSheet.create({ sold: { alignItems: "center" } });
