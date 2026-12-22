import { create } from "@bufbuild/protobuf";
import { type FieldMask, FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import * as pb from "@moneymap/contract/home";
import type { Currency } from "../lib/money";
import type {
  AccountType,
  CategorySort,
  ChangeSet,
  Edit,
  EditableKind,
  Flow,
  Patch,
  SavedChange,
  SheetName,
} from "./model";

const cents = (n: bigint | undefined) => (n === undefined ? null : Number(n));
const currency = (c: pb.Currency): Currency => (c === pb.Currency.USD ? "USD" : "CAD");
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

function keyOf<K extends string, V>(names: Record<K, V>, value: V): K | undefined {
  return (Object.keys(names) as K[]).find((name) => names[name] === value);
}

const SHEETS: Partial<Record<pb.Page, SheetName>> = {
  [pb.Page.TRANSACTIONS]: "transactions",
  [pb.Page.TRANSFERS]: "transfers",
  [pb.Page.INVESTMENTS]: "investments",
};

const OPERATIONS = {
  create: pb.Operation.CREATE,
  update: pb.Operation.UPDATE,
  delete: pb.Operation.DELETE,
} as const;

export function readRecord(message: pb.Record): Omit<SavedChange, "op"> | null {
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
          amount: cents(t.amountCents),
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
    case "account": {
      const a = kind.value;
      return {
        kind: "account",
        id,
        record: {
          id,
          name: a.name,
          type: keyOf(ACCOUNT_TYPES, a.type) ?? "chequing",
          currency: currency(a.currency),
          institution: a.institution,
          last4: a.last4,
          ownerId: a.ownerUserId ?? null,
          startOn: a.startOn,
          startBalance: Number(a.startBalanceCents),
          creditLimit: cents(a.creditLimitCents),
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
          currency: currency(h.currency),
          timeZone: h.timeZone,
          startFrom: h.startFrom ?? null,
          startSkips: h.startSkips.flatMap((page) => SHEETS[page] ?? []),
        },
      };
    }
    case "memberSettings": {
      const record = { id, categorySort: keyOf(SORTS, kind.value.categorySort) ?? null };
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

const FIELDS: { [K in EditableKind]: Record<keyof Patch<K>, string> } = {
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
  memberSettings: { categorySort: "category_sort" },
};

const optionalCents = (n: number | null | undefined) => (n == null ? undefined : BigInt(n));

const writeFlow = (type: Flow | undefined) =>
  type && (type === "income" ? pb.Flow.INCOME : pb.Flow.EXPENSE);

const WRITERS: { [K in EditableKind]: (fields: Patch<K>) => pb.Record["kind"] } = {
  transaction: (t) => ({
    case: "transaction",
    value: create(pb.TransactionSchema, {
      happenedOn: t.date,
      type: writeFlow(t.type),
      accountId: t.accountId,
      amountCents: optionalCents(t.amount),
      payee: t.payee,
      categoryId: t.categoryId ?? undefined,
      description: t.description,
      reimbursableCents: optionalCents(t.reimbursable),
    }),
  }),
  reimbursement: (r) => ({
    case: "reimbursement",
    value: create(pb.ReimbursementSchema, {
      expenseId: r.expenseId,
      depositId: r.depositId,
      amountCents: optionalCents(r.amount),
    }),
  }),
  account: (a) => ({
    case: "account",
    value: create(pb.AccountSchema, {
      name: a.name,
      type: a.type && ACCOUNT_TYPES[a.type],
      currency: a.currency && (a.currency === "USD" ? pb.Currency.USD : pb.Currency.CAD),
      institution: a.institution,
      last4: a.last4,
      ownerUserId: a.ownerId ?? undefined,
      startOn: a.startOn,
      startBalanceCents: optionalCents(a.startBalance),
      creditLimitCents: optionalCents(a.creditLimit),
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
  memberSettings: (m) => ({
    case: "memberSettings",
    value: create(pb.MemberSettingsSchema, {
      categorySort: m.categorySort ? SORTS[m.categorySort] : undefined,
    }),
  }),
};

const writeRecord = <K extends EditableKind>(kind: K, id: string, fields: Patch<K>): pb.Record =>
  create(pb.RecordSchema, { id, kind: WRITERS[kind](fields) });

function fieldMask(kind: EditableKind, patch: object): FieldMask {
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
