/* Translates between the contract's messages and the app's records (model.ts). Nothing else reads or writes messages. */
import { create } from "@bufbuild/protobuf";
import { type FieldMask, FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import * as pb from "@moneymap/contract/home";
import type { Currency } from "../lib/money";
import type {
  AccountGroup,
  CategorySort,
  ChangeSet,
  Edit,
  EditableKind,
  Flow,
  Patch,
  RecordTypes,
  SavedChange,
  SheetName,
} from "./model";

const cents = (n: bigint | undefined) => (n === undefined ? null : Number(n));
const currency = (c: pb.Currency): Currency => (c === pb.Currency.USD ? "USD" : "CAD");
const flow = (f: pb.Flow): Flow => (f === pb.Flow.INCOME ? "income" : "expense");

const GROUPS: Partial<Record<pb.AccountType, AccountGroup>> = {
  [pb.AccountType.TFSA]: "investment",
  [pb.AccountType.RRSP]: "investment",
  [pb.AccountType.FHSA]: "investment",
  [pb.AccountType.NON_REGISTERED]: "investment",
  [pb.AccountType.CREDIT_CARD]: "credit",
  [pb.AccountType.MORTGAGE]: "loan",
  [pb.AccountType.LINE_OF_CREDIT]: "loan",
  [pb.AccountType.AUTO_LOAN]: "loan",
  [pb.AccountType.STUDENT_LOAN]: "loan",
  [pb.AccountType.PERSONAL_LOAN]: "loan",
};

const SHEETS: Partial<Record<pb.Page, SheetName>> = {
  [pb.Page.TRANSACTIONS]: "transactions",
  [pb.Page.TRANSFERS]: "transfers",
  [pb.Page.INVESTMENTS]: "investments",
};

const SORTS: Partial<Record<pb.CategorySort, CategorySort>> = {
  [pb.CategorySort.DEFAULT]: "default",
  [pb.CategorySort.NAME]: "name",
  [pb.CategorySort.CUSTOM]: "custom",
};

const OPERATIONS = {
  create: pb.Operation.CREATE,
  update: pb.Operation.UPDATE,
  delete: pb.Operation.DELETE,
} as const;

/* ---------- Reading ---------- */

/** Null for a kind of record this app doesn't use yet. */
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
          group: GROUPS[a.type] ?? "cash",
          currency: currency(a.currency),
          institution: a.institution,
          last4: a.last4,
          disabled: a.disabledOn !== undefined,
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
      const record = { id, categorySort: SORTS[kind.value.categorySort] ?? null };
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

/* ---------- Writing ---------- */

/* What each of the app's fields is called in the contract. */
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
};

const optionalCents = (n: number | null | undefined) => (n == null ? undefined : BigInt(n));

function writeRecord<K extends EditableKind>(kind: K, id: string, fields: Patch<K>): pb.Record {
  if (kind === "transaction") {
    const t = fields as Partial<RecordTypes["transaction"]>;
    const value = create(pb.TransactionSchema, {
      happenedOn: t.date,
      type: t.type && (t.type === "income" ? pb.Flow.INCOME : pb.Flow.EXPENSE),
      accountId: t.accountId,
      amountCents: optionalCents(t.amount),
      payee: t.payee,
      categoryId: t.categoryId ?? undefined,
      description: t.description,
      reimbursableCents: optionalCents(t.reimbursable),
    });
    return create(pb.RecordSchema, { id, kind: { case: "transaction", value } });
  }
  const r = fields as Partial<RecordTypes["reimbursement"]>;
  const value = create(pb.ReimbursementSchema, {
    expenseId: r.expenseId,
    depositId: r.depositId,
    amountCents: optionalCents(r.amount),
  });
  return create(pb.RecordSchema, { id, kind: { case: "reimbursement", value } });
}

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
