import { uid } from "../format";
import { t } from "../i18n";
import type { LedgerData, Posting, TaxCategory, Transaction, TransactionMetadataEntry } from "../types";
import { activeOn, addTransaction, isHousehold, removeTransaction, updateTransaction } from "./ledger";
import { formatDirective } from "./formatter";
import { ledgerFiscalYear } from "./fiscal";
import { getTxnMeta } from "./metadata";
import { percentToBasisPoints } from "./rule-entry";

type Entry = Omit<Transaction, "id">;
export interface SplitDraft {
  total: string;
  percent: string;
  basis: string;
  expense: string;
  taxCategory?: TaxCategory;
  personal: boolean;
  payment: string;
  household: string;
  category: string;
}

export const draw = "Equity:OwnerDraw";
export const contribution = "Equity:OwnerContribution";
export const transfer = "Equity:BusinessTransfer";
const splitKey = "accounting-split";
const mirrorKey = "accounting-from-split";
const fields = [splitKey, "accounting-total", "accounting-percent", "accounting-basis",
  "accounting-household", "accounting-category", "accounting-payment"];

export function splitAmounts(total: string, percent: string) {
  const bp = percentToBasisPoints(percent);
  const yen = Number(total);
  if (!/^\d+(?:\.0+)?$/.test(total) || !Number.isSafeInteger(yen) || yen <= 0 ||
      !bp || bp >= 10000) return;
  // Integer yen. Assign the entire remainder to the household, including fractions of a yen.
  const business = Number(BigInt(yen) * BigInt(bp) / 10000n);
  if (!business) return;
  return { total: yen, business, household: yen - business };
}

export function householdCategory(expense: string) {
  switch (expense) {
    case "Expenses:Rent": return "Expenses:Housing";
    case "Expenses:Utilities":
    case "Expenses:Communication": return expense;
    case "Expenses:Supplies": return "Expenses:DailyGoods";
    case "Expenses:Travel": return "Expenses:Transport";
    case "Expenses:Insurance": return "Expenses:PersonalInsurance";
    default: return "Expenses:Other";
  }
}

export function splitId(txn?: Entry) {
  return getTxnMeta(txn?.metadata, splitKey);
}

export function mirrorId(txn: Entry) {
  return getTxnMeta(txn.metadata, mirrorKey);
}

export function householdPath(txn?: Entry) {
  return splitId(txn) ? getTxnMeta(txn?.metadata, "accounting-household") : "";
}

export function sameYearHousehold(home: LedgerData, path: string, year: number, startMonth: number) {
  return isHousehold(home) && home.options.operating_currency === "JPY" && ledgerFiscalYear(path, home, startMonth) === year;
}

function metadata(values: Record<string, string>): TransactionMetadataEntry[] {
  return Object.entries(values).filter(([, value]) => value).map(([key, value]) =>
    ({ postingIndex: 0, entry: [key, JSON.stringify(value)] }));
}

const post = (account: string, amount: number): Posting => ({ account, amount, currency: "JPY" });
const isPayment = (account: string) => /^(Assets|Liabilities):/.test(account);

function businessPostings(draft: SplitDraft) {
  const amounts = splitAmounts(draft.total, draft.percent);
  if (!amounts) throw new Error(t("split.invalid"));
  const { total, business, household } = amounts;
  const expense = { ...post(draft.expense, business), taxCategory: draft.taxCategory };
  if (!draft.expense.startsWith("Expenses:") || (!draft.personal && !isPayment(draft.payment))) {
    throw new Error(t("txn.invalid"));
  }
  return draft.personal
    ? [expense, post(contribution, -business)]
    : [expense, post(draw, household), post(draft.payment, -total)];
}

export function allocateExpense(txn: Entry, draft: SplitDraft): Entry {
  const postings = businessPostings(draft);
  const id = splitId(txn) || uid();
  const extra = metadata({
    [splitKey]: id,
    "accounting-total": draft.total,
    "accounting-percent": draft.percent,
    "accounting-basis": draft.basis.trim(),
    "accounting-household": draft.household,
    "accounting-category": draft.household ? draft.category : "",
    "accounting-payment": draft.household && draft.personal ? draft.payment : "",
  });
  return { ...txn, postings, metadata: [
    ...(txn.metadata ?? []).filter(m => !fields.includes(m.entry[0])), ...extra,
  ] };
}

// Derive the business accounts from the actual postings so account renames survive.
export function readSplit(txn: Entry): SplitDraft | undefined {
  if (!splitId(txn)) return;
  const field = (key: string) => getTxnMeta(txn.metadata, key);
  const expense = txn.postings[0];
  const credit = txn.postings[txn.postings.length - 1];
  const personal = credit?.account === contribution;
  return {
    total: field("accounting-total"), percent: field("accounting-percent"), basis: field("accounting-basis"),
    expense: expense?.account ?? "", taxCategory: expense?.taxCategory, personal,
    payment: personal ? field("accounting-payment") : credit?.account ?? "",
    household: householdPath(txn), category: field("accounting-category"),
  };
}

export function canEditSplit(txn: Entry) {
  const draft = readSplit(txn);
  if (!draft) return false;
  try {
    const expected = businessPostings(draft);
    return expected.length === txn.postings.length && expected.every((p, i) => {
      const actual = txn.postings[i];
      return actual.account === p.account && actual.amount === p.amount && actual.currency === p.currency &&
        actual.taxCategory === p.taxCategory && !actual.exactAmount && !actual.metadata &&
        !actual.comment && !actual.taxComment;
    });
  } catch { return false; }
}

export function householdEntry(source: Entry): Entry {
  const draft = readSplit(source);
  const amounts = draft && splitAmounts(draft.total, draft.percent);
  if (!draft?.household || !amounts || !draft.category.startsWith("Expenses:") ||
      (draft.personal && !isPayment(draft.payment))) throw new Error(t("split.target"));
  const { total, business, household } = amounts;
  const expense = post(draft.category, household);
  // Only the payment is shared. Keep receipts, notes, tax, tags and schedules in the business ledger.
  return {
    date: source.date, flag: source.flag, payee: source.payee, narration: source.narration,
    tags: [], links: [], metadata: metadata({ [mirrorKey]: splitId(source) }),
    postings: draft.personal
      ? [expense, post(transfer, business), post(draft.payment, -total)]
      : [expense, post(transfer, -household)],
  };
}

export function activeYenAccounts(ledger: LedgerData, txn: Entry) {
  return txn.postings.every(p => ledger.accounts.some(a => a.name === p.account && activeOn(a, txn.date)
    && (!a.currencies.length || a.currencies.includes("JPY"))));
}

export interface SplitChange {
  before?: Entry;
  after?: Entry;
}

export function updateHousehold(ledger: LedgerData, { before, after }: SplitChange) {
  if (!isHousehold(ledger) || ledger.options.operating_currency !== "JPY") throw new Error(t("split.target"));
  const id = splitId(after ?? before);
  const matches = ledger.transactions.filter(txn => mirrorId(txn) === id);
  const existing = matches[0];
  if (!id || (splitId(before) && splitId(before) !== id) || matches.length !== (householdPath(before) ? 1 : 0)) {
    throw new Error(t("split.conflict"));
  }
  if (existing) {
    const expected = before && householdEntry(before);
    // Never replace a manually modified counterpart, even if its ID still matches.
    const render = (data: Transaction) => formatDirective({ type: "transaction", data }, 0);
    if (!expected || render(existing) !== render({ ...expected, id: existing.id }) ||
        ledger.directives.some(d => d.type === "transaction" && d.data.id === existing.id && d.inlineComment)) {
      throw new Error(t("split.conflict"));
    }
    if (!after) return removeTransaction(ledger, existing.id);
  }
  if (!after) throw new Error(t("split.conflict"));
  const entry = householdEntry(after);
  if (!activeYenAccounts(ledger, entry)) throw new Error(t("split.target"));
  return existing ? updateTransaction(ledger, existing.id, entry) : addTransaction(ledger, entry);
}
