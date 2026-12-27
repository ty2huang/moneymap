import type { Member, Records, SetupStep } from "@moneymap/client/data/model";
import type { IconName } from "@moneymap/client/look/icons";

interface About {
  title: string;
  text: string;
  icon: IconName;
  to: string;
  // What the page is called.
  page: string;
}

export const STEPS: Record<SetupStep, About> = {
  categories: {
    title: "Set up your categories",
    text: "Add, hide or reorder categories so they match how your household spends and earns.",
    icon: "tag",
    to: "/categories",
    page: "Categories",
  },
  accounts: {
    title: "Add your accounts",
    text: "Bank accounts, credit cards, investments and loans, each with today’s balance.",
    icon: "wallet",
    to: "/accounts",
    page: "Accounts",
  },
  transactions: {
    title: "Record transactions",
    text: "What you spend and earn. Type them in, or paste rows from your bank’s export.",
    icon: "list",
    to: "/transactions",
    page: "Transactions",
  },
  transfers: {
    title: "Record transfers",
    text: "Money moved between your own accounts, such as paying a card or saving to a TFSA.",
    icon: "transfer",
    to: "/transfers",
    page: "Transfers",
  },
  investments: {
    title: "Record investments",
    text: "Buys, sells and dividends in your investment accounts, so holdings and gains add up.",
    icon: "trending",
    to: "/investments",
    page: "Investments",
  },
  invite: {
    title: "Invite your household",
    text: "Add the people you share money with. You choose whether each can edit or only view.",
    icon: "userPlus",
    to: "/household",
    page: "Household",
  },
};

export interface Progress {
  step: SetupStep;
  // What shows that it's done, such as "8 accounts". Null if nothing does.
  found: string | null;
  // The person marked it as done themselves.
  isMarked: boolean;
}

export const isDone = ({ found, isMarked }: Progress) => found !== null || isMarked;

const count = (n: number, one: string, many = `${one}s`) =>
  n ? `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}` : null;

function categoriesFound(category: Records["category"]): string | null {
  const all = [...category.values()];
  const changed = all.filter((c) => !c.builtin || c.hidden).length;
  if (changed) return `${count(changed, "change")} so far`;
  return all.some((c) => c.customPosition !== null) ? "in your own order" : null;
}

export function setupProgress(
  records: Pick<
    Records,
    "account" | "category" | "memberSettings" | "trade" | "transaction" | "transfer"
  >,
  me: Member,
  people: readonly Member[],
  // Whether there's a page to invite people on. There isn't in local mode.
  canInvite: boolean,
): Progress[] {
  const others = people.filter((p) => p.userId !== me.userId && !p.hasLeft).length;
  const found: Record<SetupStep, string | null> = {
    categories: categoriesFound(records.category),
    accounts: count(records.account.size, "account"),
    transactions: count(records.transaction.size, "transaction"),
    transfers: count(records.transfer.size, "transfer"),
    investments: count(records.trade.size, "trade"),
    invite: others ? `${count(others, "person", "people")} joined` : null,
  };
  const marked = records.memberSettings.get(me.userId)?.setupStepsDone ?? [];
  return (Object.keys(STEPS) as SetupStep[])
    .filter((step) => step !== "invite" || (canInvite && me.role === "owner"))
    .map((step) => ({ step, found: found[step], isMarked: marked.includes(step) }));
}
