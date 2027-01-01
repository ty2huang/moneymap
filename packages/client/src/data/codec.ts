import { create } from "@bufbuild/protobuf";
import { type FieldMask, FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import * as pb from "@moneymap/contract/home";
import type { Currency } from "../lib/money";
import type {
  AccountType,
  AssetType,
  CategorySort,
  CategorySuggestion,
  ChangeSet,
  DatedPage,
  Edit,
  Flow,
  Kind,
  Page,
  Patch,
  Plan,
  SavedChange,
  SavedRecord,
  SetupStep,
  ValuationMethod,
} from "./model";

export const readOptional = (n: bigint | undefined) => (n === undefined ? null : Number(n));
export const readCurrency = (c: pb.Currency): Currency => (c === pb.Currency.USD ? "USD" : "CAD");
const writeCurrency = (c: Currency | undefined) =>
  c && (c === "USD" ? pb.Currency.USD : pb.Currency.CAD);
const flow = (f: pb.Flow): Flow => (f === pb.Flow.INCOME ? "income" : "expense");

const ACCOUNT_TYPES: Record<AccountType, pb.AccountType> = {
  chequing: pb.AccountType.CHEQUING,
  savings: pb.AccountType.SAVINGS,
  cash: pb.AccountType.CASH,
  tfsa: pb.AccountType.TFSA,
  rrsp: pb.AccountType.RRSP,
  fhsa: pb.AccountType.FHSA,
  nonRegistered: pb.AccountType.NON_REGISTERED,
  creditCard: pb.AccountType.CREDIT_CARD,
  mortgage: pb.AccountType.MORTGAGE,
  lineOfCredit: pb.AccountType.LINE_OF_CREDIT,
  autoLoan: pb.AccountType.AUTO_LOAN,
  studentLoan: pb.AccountType.STUDENT_LOAN,
  personalLoan: pb.AccountType.PERSONAL_LOAN,
};

const SORTS: Record<CategorySort, pb.CategorySort> = {
  default: pb.CategorySort.DEFAULT,
  name: pb.CategorySort.NAME,
  custom: pb.CategorySort.CUSTOM,
};

const SUGGESTIONS: Record<CategorySuggestion, pb.CategorySuggestion> = {
  "most-recent": pb.CategorySuggestion.MOST_RECENT,
  "most-common": pb.CategorySuggestion.MOST_COMMON,
};

const SETUP_STEPS: Record<SetupStep, pb.SetupStep> = {
  categories: pb.SetupStep.CATEGORIES,
  accounts: pb.SetupStep.ACCOUNTS,
  transactions: pb.SetupStep.TRANSACTIONS,
  transfers: pb.SetupStep.TRANSFERS,
  investments: pb.SetupStep.INVESTMENTS,
  invite: pb.SetupStep.INVITE,
};

function keyOf<K extends string, V>(names: Record<K, V>, value: V): K | undefined {
  return (Object.keys(names) as K[]).find((name) => names[name] === value);
}

const ASSET_TYPES: Record<AssetType, pb.AssetType> = {
  realEstate: pb.AssetType.REAL_ESTATE,
  vehicle: pb.AssetType.VEHICLE,
  valuables: pb.AssetType.VALUABLES,
  business: pb.AssetType.BUSINESS,
  other: pb.AssetType.OTHER,
};

const METHODS: Record<ValuationMethod, pb.ValuationMethod> = {
  estimate: pb.ValuationMethod.ESTIMATE,
  appraisal: pb.ValuationMethod.APPRAISAL,
  propertyAssessment: pb.ValuationMethod.PROPERTY_ASSESSMENT,
  marketComparison: pb.ValuationMethod.MARKET_COMPARISON,
  purchasePrice: pb.ValuationMethod.PURCHASE_PRICE,
};

const PLANS: Record<Plan, pb.Plan> = { tfsa: pb.Plan.TFSA, rrsp: pb.Plan.RRSP, fhsa: pb.Plan.FHSA };

const DATED_PAGES: Record<DatedPage, pb.Page> = {
  transactions: pb.Page.TRANSACTIONS,
  transfers: pb.Page.TRANSFERS,
  investments: pb.Page.INVESTMENTS,
  incomeExpenses: pb.Page.INCOME_EXPENSES,
  netWorth: pb.Page.NET_WORTH,
};
const PAGES: Record<Page, pb.Page> = {
  ...DATED_PAGES,
  overview: pb.Page.OVERVIEW,
  accounts: pb.Page.ACCOUNTS,
  holdings: pb.Page.HOLDINGS,
  assets: pb.Page.ASSETS,
  contributionLimits: pb.Page.CONTRIBUTION_LIMITS,
  categories: pb.Page.CATEGORIES,
  household: pb.Page.HOUSEHOLD,
  preferences: pb.Page.PREFERENCES,
  homeServer: pb.Page.HOME_SERVER,
};

// Undefined for one that only a newer app has.
export const readPage = (page: pb.Page): Page | undefined => keyOf(PAGES, page);
export const writePage = (page: Page): pb.Page => PAGES[page];

export const readPlan = (plan: pb.Plan): Plan => keyOf(PLANS, plan) ?? "tfsa";
export const readAssetType = (type: pb.AssetType): AssetType => keyOf(ASSET_TYPES, type) ?? "other";

const OPERATIONS = {
  create: pb.Operation.CREATE,
  update: pb.Operation.UPDATE,
  delete: pb.Operation.DELETE,
} as const;

export function readRecord(message: pb.Record): SavedRecord | null {
  const { id, kind } = message;
  switch (kind.case) {
    case "transaction": {
      const t = kind.value;
      return {
        kind: "transaction",
        id,
        record: {
          id,
          date: t.happenedOn,
          type: flow(t.type),
          accountId: t.accountId,
          amount: readOptional(t.amountCents),
          payee: t.payee,
          categoryId: t.categoryId ?? null,
          description: t.description,
          reimbursable: Number(t.reimbursableCents),
        },
      };
    }
    case "reimbursement": {
      const { expenseId, depositId, amountCents } = kind.value;
      const record = { id, expenseId, depositId, amount: Number(amountCents) };
      return { kind: "reimbursement", id, record };
    }
    case "transfer": {
      const t = kind.value;
      return {
        kind: "transfer",
        id,
        record: {
          id,
          date: t.sentOn,
          receivedOn: t.receivedOn,
          fromId: t.fromAccountId ?? null,
          toId: t.toAccountId ?? null,
          sent: readOptional(t.sentCents),
          received: readOptional(t.receivedCents),
          description: t.description,
        },
      };
    }
    case "trade": {
      const t = kind.value;
      return {
        kind: "trade",
        id,
        record: {
          id,
          date: t.tradedOn,
          side: t.side === pb.Side.SELL ? "sell" : "buy",
          accountId: t.accountId,
          symbol: t.symbol,
          exchange: t.exchange,
          shares: readOptional(t.sharesE8),
          price: readOptional(t.priceE8),
          fee: Number(t.feeCents),
          description: t.description,
        },
      };
    }
    case "sharePrice": {
      const p = kind.value;
      return {
        kind: "sharePrice",
        id,
        record: {
          id,
          symbol: p.symbol,
          exchange: p.exchange,
          currency: readCurrency(p.currency),
          date: p.pricedOn,
          price: Number(p.priceE8),
        },
      };
    }
    case "asset": {
      const a = kind.value;
      return {
        kind: "asset",
        id,
        record: {
          id,
          name: a.name,
          type: readAssetType(a.type),
          ownerId: a.ownerUserId ?? null,
          purchasedOn: a.purchasedOn ?? null,
          purchasePrice: readOptional(a.purchasePriceCents),
          loanId: a.linkedAccountId ?? null,
          soldOn: a.soldOn ?? null,
          soldPrice: readOptional(a.soldPriceCents),
          notes: a.notes,
        },
      };
    }
    case "assetValue": {
      const v = kind.value;
      return {
        kind: "assetValue",
        id,
        record: {
          id,
          assetId: v.assetId,
          date: v.valuedOn,
          value: Number(v.valueCents),
          method: keyOf(METHODS, v.method) ?? "estimate",
        },
      };
    }
    case "roomEntry": {
      const r = kind.value;
      return {
        kind: "roomEntry",
        id,
        record: {
          id,
          plan: readPlan(r.plan),
          userId: r.userId,
          asOf: r.asOf,
          amount: Number(r.amountCents),
          lifetimeLeft: readOptional(r.lifetimeLeftCents),
        },
      };
    }
    case "account": {
      const a = kind.value;
      return {
        kind: "account",
        id,
        record: {
          id,
          name: a.name,
          type: keyOf(ACCOUNT_TYPES, a.type) ?? "chequing",
          currency: readCurrency(a.currency),
          institution: a.institution,
          last4: a.last4,
          ownerId: a.ownerUserId ?? null,
          startOn: a.startOn,
          startBalance: Number(a.startBalanceCents),
          creditLimit: readOptional(a.creditLimitCents),
          interestRate: a.interestRateE3 ?? null,
          disabledOn: a.disabledOn ?? null,
        },
      };
    }
    case "category": {
      const c = kind.value;
      return {
        kind: "category",
        id,
        record: {
          id,
          type: flow(c.type),
          parentId: c.parentId ?? null,
          name: c.name,
          icon: c.icon,
          builtin: c.builtin,
          defaultPosition: c.defaultPosition,
          customPosition: c.customPosition ?? null,
          hidden: c.hidden,
        },
      };
    }
    case "householdSettings": {
      const h = kind.value;
      return {
        kind: "householdSettings",
        id,
        record: {
          id,
          currency: readCurrency(h.currency),
          startFrom: h.startFrom ?? null,
          startSkips: h.startSkips.flatMap((page) => keyOf(DATED_PAGES, page) ?? []),
          // Servers before protocol 6 don't say.
          categorySuggestion: keyOf(SUGGESTIONS, h.categorySuggestion) ?? "most-recent",
        },
      };
    }
    case "memberSettings": {
      const { categorySort, reportHiddenCategoryIds, setupStepsDone } = kind.value;
      const record = {
        id,
        categorySort: keyOf(SORTS, categorySort) ?? null,
        reportHiddenIds: reportHiddenCategoryIds,
        setupStepsDone: setupStepsDone.flatMap((step) => keyOf(SETUP_STEPS, step) ?? []),
      };
      return { kind: "memberSettings", id, record };
    }
    default:
      return null;
  }
}

export function readChangeSet(message: pb.ChangeSet): ChangeSet {
  const changes = message.changes.flatMap((change): SavedChange[] => {
    const found = change.record && readRecord(change.record);
    if (!found) return [];
    const op =
      change.operation === pb.Operation.DELETE
        ? "delete"
        : change.operation === pb.Operation.CREATE
          ? "create"
          : "update";
    return [{ ...found, op } as SavedChange];
  });
  return { seq: Number(message.seq), commitId: message.commitId, userId: message.userId, changes };
}

const FIELDS: { [K in Kind]: Record<keyof Patch<K>, string> } = {
  transaction: {
    date: "happened_on",
    type: "type",
    accountId: "account_id",
    amount: "amount_cents",
    payee: "payee",
    categoryId: "category_id",
    description: "description",
    reimbursable: "reimbursable_cents",
  },
  reimbursement: {
    expenseId: "expense_id",
    depositId: "deposit_id",
    amount: "amount_cents",
  },
  transfer: {
    date: "sent_on",
    receivedOn: "received_on",
    fromId: "from_account_id",
    toId: "to_account_id",
    sent: "sent_cents",
    received: "received_cents",
    description: "description",
  },
  trade: {
    date: "traded_on",
    side: "side",
    accountId: "account_id",
    symbol: "symbol",
    exchange: "exchange",
    shares: "shares_e8",
    price: "price_e8",
    fee: "fee_cents",
    description: "description",
  },
  sharePrice: {
    symbol: "symbol",
    exchange: "exchange",
    currency: "currency",
    date: "priced_on",
    price: "price_e8",
  },
  asset: {
    name: "name",
    type: "type",
    ownerId: "owner_user_id",
    purchasedOn: "purchased_on",
    purchasePrice: "purchase_price_cents",
    loanId: "linked_account_id",
    soldOn: "sold_on",
    soldPrice: "sold_price_cents",
    notes: "notes",
  },
  assetValue: {
    assetId: "asset_id",
    date: "valued_on",
    value: "value_cents",
    method: "method",
  },
  roomEntry: {
    plan: "plan",
    userId: "user_id",
    asOf: "as_of",
    amount: "amount_cents",
    lifetimeLeft: "lifetime_left_cents",
  },
  account: {
    name: "name",
    type: "type",
    currency: "currency",
    institution: "institution",
    last4: "last4",
    ownerId: "owner_user_id",
    startOn: "start_on",
    startBalance: "start_balance_cents",
    creditLimit: "credit_limit_cents",
    interestRate: "interest_rate_e3",
    disabledOn: "disabled_on",
  },
  category: {
    type: "type",
    parentId: "parent_id",
    name: "name",
    icon: "icon",
    builtin: "builtin",
    defaultPosition: "default_position",
    customPosition: "custom_position",
    hidden: "hidden",
  },
  householdSettings: {
    currency: "currency",
    startFrom: "start_from",
    startSkips: "start_skips",
    categorySuggestion: "category_suggestion",
  },
  memberSettings: {
    categorySort: "category_sort",
    reportHiddenIds: "report_hidden_category_ids",
    setupStepsDone: "setup_steps_done",
  },
};

const optionalBig = (n: number | null | undefined) => (n == null ? undefined : BigInt(n));

const writeFlow = (type: Flow | undefined) =>
  type && (type === "income" ? pb.Flow.INCOME : pb.Flow.EXPENSE);

const WRITERS: { [K in Kind]: (fields: Patch<K>) => pb.Record["kind"] } = {
  transaction: (t) => ({
    case: "transaction",
    value: create(pb.TransactionSchema, {
      happenedOn: t.date,
      type: writeFlow(t.type),
      accountId: t.accountId,
      amountCents: optionalBig(t.amount),
      payee: t.payee,
      categoryId: t.categoryId ?? undefined,
      description: t.description,
      reimbursableCents: optionalBig(t.reimbursable),
    }),
  }),
  reimbursement: (r) => ({
    case: "reimbursement",
    value: create(pb.ReimbursementSchema, {
      expenseId: r.expenseId,
      depositId: r.depositId,
      amountCents: optionalBig(r.amount),
    }),
  }),
  transfer: (t) => ({
    case: "transfer",
    value: create(pb.TransferSchema, {
      sentOn: t.date,
      receivedOn: t.receivedOn,
      fromAccountId: t.fromId ?? undefined,
      toAccountId: t.toId ?? undefined,
      sentCents: optionalBig(t.sent),
      receivedCents: optionalBig(t.received),
      description: t.description,
    }),
  }),
  trade: (t) => ({
    case: "trade",
    value: create(pb.TradeSchema, {
      tradedOn: t.date,
      side: t.side && (t.side === "sell" ? pb.Side.SELL : pb.Side.BUY),
      accountId: t.accountId,
      symbol: t.symbol,
      exchange: t.exchange,
      sharesE8: optionalBig(t.shares),
      priceE8: optionalBig(t.price),
      feeCents: optionalBig(t.fee),
      description: t.description,
    }),
  }),
  sharePrice: (p) => ({
    case: "sharePrice",
    value: create(pb.SharePriceSchema, {
      symbol: p.symbol,
      exchange: p.exchange,
      currency: writeCurrency(p.currency),
      pricedOn: p.date,
      priceE8: optionalBig(p.price),
    }),
  }),
  asset: (a) => ({
    case: "asset",
    value: create(pb.AssetSchema, {
      name: a.name,
      type: a.type && ASSET_TYPES[a.type],
      ownerUserId: a.ownerId ?? undefined,
      purchasedOn: a.purchasedOn ?? undefined,
      purchasePriceCents: optionalBig(a.purchasePrice),
      linkedAccountId: a.loanId ?? undefined,
      soldOn: a.soldOn ?? undefined,
      soldPriceCents: optionalBig(a.soldPrice),
      notes: a.notes,
    }),
  }),
  assetValue: (v) => ({
    case: "assetValue",
    value: create(pb.AssetValueSchema, {
      assetId: v.assetId,
      valuedOn: v.date,
      valueCents: optionalBig(v.value),
      method: v.method && METHODS[v.method],
    }),
  }),
  roomEntry: (r) => ({
    case: "roomEntry",
    value: create(pb.RoomEntrySchema, {
      plan: r.plan && PLANS[r.plan],
      userId: r.userId,
      asOf: r.asOf,
      amountCents: optionalBig(r.amount),
      lifetimeLeftCents: optionalBig(r.lifetimeLeft),
    }),
  }),
  account: (a) => ({
    case: "account",
    value: create(pb.AccountSchema, {
      name: a.name,
      type: a.type && ACCOUNT_TYPES[a.type],
      currency: writeCurrency(a.currency),
      institution: a.institution,
      last4: a.last4,
      ownerUserId: a.ownerId ?? undefined,
      startOn: a.startOn,
      startBalanceCents: optionalBig(a.startBalance),
      creditLimitCents: optionalBig(a.creditLimit),
      interestRateE3: a.interestRate ?? undefined,
      disabledOn: a.disabledOn ?? undefined,
    }),
  }),
  category: (c) => ({
    case: "category",
    value: create(pb.CategorySchema, {
      type: writeFlow(c.type),
      parentId: c.parentId ?? undefined,
      name: c.name,
      icon: c.icon,
      builtin: c.builtin,
      defaultPosition: c.defaultPosition,
      customPosition: c.customPosition ?? undefined,
      hidden: c.hidden,
    }),
  }),
  householdSettings: (h) => ({
    case: "householdSettings",
    value: create(pb.HouseholdSettingsSchema, {
      currency: writeCurrency(h.currency),
      startFrom: h.startFrom ?? undefined,
      startSkips: h.startSkips?.map((page) => PAGES[page]),
      categorySuggestion: h.categorySuggestion && SUGGESTIONS[h.categorySuggestion],
    }),
  }),
  memberSettings: (m) => ({
    case: "memberSettings",
    value: create(pb.MemberSettingsSchema, {
      categorySort: m.categorySort ? SORTS[m.categorySort] : undefined,
      reportHiddenCategoryIds: m.reportHiddenIds,
      setupStepsDone: m.setupStepsDone?.map((step) => SETUP_STEPS[step]),
    }),
  }),
};

const writeRecord = <K extends Kind>(kind: K, id: string, fields: Patch<K>): pb.Record =>
  create(pb.RecordSchema, { id, kind: WRITERS[kind](fields) });

function fieldMask(kind: Kind, patch: object): FieldMask {
  const names = FIELDS[kind] as Record<string, string>;
  return create(FieldMaskSchema, { paths: Object.keys(patch).flatMap((key) => names[key] ?? []) });
}

export function writeEdit(edit: Edit): pb.Change {
  const { kind, id } = edit;
  const operation = OPERATIONS[edit.op];
  if (edit.op === "create") {
    return create(pb.ChangeSchema, { operation, record: writeRecord(kind, id, edit.record) });
  }
  const expected = edit.expected && writeRecord(kind, id, edit.expected);
  if (edit.op === "delete") {
    return create(pb.ChangeSchema, { operation, record: writeRecord(kind, id, {}), expected });
  }
  return create(pb.ChangeSchema, {
    operation,
    record: writeRecord(kind, id, edit.patch),
    fields: fieldMask(kind, edit.patch),
    expected,
  });
}
