import { type Household, saveEdits, takeStep } from "../app/household";
import type { Edit, Records, Transaction } from "../data/model";
import { type Currency, centsText, money } from "../lib/money";
import { remember } from "../lib/remember";
import type { SheetData, SheetSource } from "../sheet/types";
import { toast } from "../ui/toast";
import { makeBook } from "./categories";
import { type SheetContext, transactionColumns } from "./columns";
import {
  makeRowBuilder,
  NEW_ROW,
  signedCents,
  type TransactionPatch,
  type TransactionRow,
} from "./rows";
import { planEdit } from "./rules";

export interface TransactionData extends SheetData<TransactionRow, TransactionPatch> {
  rows: TransactionRow[];
  context: SheetContext;
  home: Currency;
  reimbursement: Records["reimbursement"];
}

export interface TransactionSource extends SheetSource<TransactionRow, TransactionPatch> {
  read: () => TransactionData;
}

const blankIn =
  (account: Records["account"]) =>
  (date: string, accountId: string): TransactionRow => ({
    id: NEW_ROW,
    isNew: true,
    date,
    type: "expense",
    accountId,
    amount: null,
    payee: "",
    categoryId: null,
    description: "",
    reimbursable: 0,
    currency: account.get(accountId)?.currency ?? "CAD",
    linked: 0,
    owed: 0,
  });

function copyOf(row: Transaction): TransactionPatch {
  const { date, type, accountId, amount, payee, categoryId, description } = row;
  return { date, type, accountId, amount, payee, categoryId, description };
}

export function transactionSource(
  household: Household,
  openLinks: (id: string) => void,
): TransactionSource {
  const { client, me } = household;
  const recordsNow = () => client.store.getState().records;

  const rowsOf = remember(makeRowBuilder());
  const bookOf = remember(makeBook);
  const accountsOf = remember((account: Records["account"]) => {
    const accounts = [...account.values()].sort((a, b) => a.name.localeCompare(b.name));
    return {
      accounts,
      accountName: (id: string) => account.get(id)?.name ?? "",
      accountIds: accounts.filter((a) => !a.disabled).map((a) => a.id),
      makeBlank: blankIn(account),
    };
  });
  const sheetOf = remember(
    (
      book: ReturnType<typeof makeBook>,
      { accounts, accountName }: ReturnType<typeof accountsOf>,
      canEdit: boolean,
    ) => {
      const getRows = () => read().rows;
      const context: SheetContext = { book, accounts, accountName, getRows, canEdit, openLinks };
      return { context, columns: transactionColumns(context) };
    },
  );
  const dataOf = remember(
    (
      rows: TransactionRow[],
      accounts: ReturnType<typeof accountsOf>,
      sheet: ReturnType<typeof sheetOf>,
      settings: Records["householdSettings"],
      reimbursement: Records["reimbursement"],
      canEdit: boolean,
    ): TransactionData => {
      const [own] = settings.values();
      return {
        rows,
        canEdit,
        reimbursement,
        columns: sheet.columns,
        context: sheet.context,
        accountIds: accounts.accountIds,
        makeBlank: accounts.makeBlank,
        home: own?.currency ?? "CAD",
        startFrom: own && !own.startSkips.includes("transactions") ? own.startFrom : null,
      };
    },
  );

  function read(): TransactionData {
    const { records, role } = client.store.getState();
    const { transaction, reimbursement, account, category, householdSettings } = records;
    const canEdit = role !== "viewer";
    const categorySort = records.memberSettings.get(me.userId)?.categorySort ?? "default";
    const accounts = accountsOf(account);
    return dataOf(
      rowsOf(transaction, reimbursement, account),
      accounts,
      sheetOf(bookOf(category, categorySort), accounts, canEdit),
      householdSettings,
      reimbursement,
      canEdit,
    );
  }

  return {
    noun: "transaction",
    accountColumn: "account",
    read,
    subscribe: client.store.subscribe,
    accountOf: (row) => row.accountId,
    copyOf,
    undo: () => takeStep(household, false),
    redo: () => takeStep(household, true),

    searchIn(row) {
      const { book, accountName } = read().context;
      const amounts =
        row.amount === null
          ? []
          : [money(signedCents(row) ?? 0, row.currency), centsText(row.amount)];
      return [
        row.payee,
        row.description,
        accountName(row.accountId),
        book.pathOf(row.categoryId),
        ...amounts,
      ];
    },

    edit(changes) {
      const edits: Edit[] = [];
      const added: string[] = [];
      const errors: string[] = [];
      for (const { row, patch } of changes) {
        const plan = planEdit(row.isNew ? null : row.id, row, patch, recordsNow());
        if ("error" in plan) errors.push(plan.error);
        else if (plan.edit) {
          edits.push(plan.edit);
          if (row.isNew) added.push(plan.id);
        }
      }
      void saveEdits(client, edits);
      return { added, errors };
    },

    remove(rows) {
      const edits = rows.map(({ id }): Edit => ({ op: "delete", kind: "transaction", id }));
      void saveEdits(client, edits);
    },

    open(row, key, typed) {
      const isIncome = row.type === "income" && Boolean(row.amount);
      const canOpen = read().canEdit || row.linked > 0;
      if (key !== "reimbursable" || !isIncome || !canOpen) return false;
      if (typed === undefined) openLinks(row.id);
      else {
        toast(
          "Only expenses can be reimbursable. Press Enter to link this income to what it pays back.",
          "info",
        );
      }
      return true;
    },
  };
}
