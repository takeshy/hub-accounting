import Big from "big.js";
import { uid } from "../format";
import type { LedgerData, Posting, Transaction, TransactionMetadataEntry } from "../types";
import { decimalAmount } from "./amount";
import { autoBalance, isBalanced } from "./ledger";
import { getTxnMeta } from "./metadata";
import { postingTag, transactionTags, withPostingTag } from "./posting-tags";

export function monthRange(month: string, offset = 0) {
  if (!/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Invalid month");
  const [year, m] = month.split("-").map(Number);
  const day = (index: number, n: number) => new Date(Date.UTC(year, index + offset, n)).toISOString().slice(0, 10);
  return { start: day(m - 1, 1), end: day(m, 0) };
}

export function matchesMarker(txn: Transaction, query: string) {
  return transactionTags(txn).some(tag => ("#" + tag).toLowerCase() === query) ||
    txn.links.some(link => ("^" + link).toLowerCase() === query);
}

// An edit keeps the implicit amount blank. Both edits and copies need the
// resolved currency and side when the user enters a concrete amount.
export function formPostings(txn: Transaction, copy: boolean) {
  const resolved = autoBalance(txn).postings;
  return txn.postings.map((posting, originalIndex) => {
    const balanced = resolved[originalIndex];
    const p = copy ? balanced : posting;
    const fields: Posting = copy ? withPostingTag({
      account: p.account, taxCategory: p.taxCategory, amount: p.amount, currency: p.currency,
    }, postingTag(p)) : p;
    return {
      credit: decimalAmount(balanced).lt(0),
      entry: {
        ...fields,
        currency: balanced.currency,
        originalIndex,
        amountInput: p.amount === null ? "" : decimalAmount(p).abs().toFixed(),
        amount: p.amount === null ? null : Math.abs(p.amount),
      },
    };
  });
}

// Keep advanced entries (implicit amounts, extra legs or posting annotations)
// in the full form so a change of category can't discard their details.
export function householdKind(txn: Transaction, currency: string) {
  if (txn.postings.length !== 2 || !isBalanced(txn) || txn.postings.some(p =>
    !p.amount || p.currency !== currency || p.comment || p.metadata || p.taxCategory || p.exactAmount)) return null;
  const [a, b] = txn.postings;
  const [debit, credit] = a.amount! > 0 ? [a.account, b.account] : [b.account, a.account];
  const payment = (name: string) => /^(Assets|Liabilities):/.test(name);
  if (payment(credit) && debit.startsWith("Expenses:")) return "expense";
  if (payment(debit) && credit.startsWith("Income:")) return "income";
  if (payment(credit) && payment(debit)) return "transfer";
  return null;
}

type Input = Posting & { amountInput?: string };

export function remainingAmount(side: Input[], opposite: Input[], index: number, currency: string) {
  const unit = side[index].currency || currency;
  let amount = new Big(0);
  for (const group of [opposite, side]) {
    for (const [i, entry] of group.entries()) {
      if (group === side && i === index) continue;
      if ((entry.currency || currency) !== unit) continue;
      if (!entry.account || entry.amount === null || !Number.isFinite(entry.amount)) return;
      const raw = entry.amountInput ?? decimalAmount(entry).toFixed();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) return;
      amount = amount.plus(new Big(raw.replace(/^[+-]/, "")).times(group === side ? -1 : 1));
    }
  }
  if (amount.gt(0)) return amount.toFixed();
}

function totals(txn: Transaction) {
  const sums = new Map<string, Big>();
  for (const p of autoBalance(txn).postings) {
    if (decimalAmount(p).gt(0)) sums.set(p.currency, decimalAmount(p).plus(sums.get(p.currency) ?? 0));
  }
  return JSON.stringify([...sums].sort(([a], [b]) => a.localeCompare(b)));
}

export function possibleDuplicate(existing: Transaction[], candidate: Omit<Transaction, "id">, editing: string | null) {
  const normalize = (value = "") => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const sum = totals({ ...candidate, id: "" });
  const payee = normalize(candidate.payee);
  return existing.find(txn => txn.id !== editing && !txn.generatedPad && txn.date === candidate.date &&
    normalize(txn.payee) === payee && (payee || normalize(txn.narration) === normalize(candidate.narration)) &&
    totals(txn) === sum);
}

// The source owns the schedule. Occurrences refer to its stable key, never a parser ID.
export const scheduleKey = "accounting-monthly";
export const occurrenceKey = "accounting-occurrence";

export function withSchedule(metadata: TransactionMetadataEntry[] | undefined, monthly: boolean, occurrence?: string) {
  const entries = [...(metadata ?? [])];
  const source = getTxnMeta(entries, scheduleKey);
  if (monthly && !source) entries.push({ entry: [scheduleKey, JSON.stringify(uid())], postingIndex: 0 });
  if (occurrence) entries.push({ entry: [occurrenceKey, JSON.stringify(occurrence)], postingIndex: 0 });
  const next = entries.filter(m => monthly || m.entry[0] !== scheduleKey);
  return next.length ? next : undefined;
}

export function monthlyDrafts(ledger: LedgerData, month: string) {
  const { start, end } = monthRange(month);
  const recorded = new Set(ledger.transactions.filter(txn => txn.date >= start && txn.date <= end)
    .map(txn => getTxnMeta(txn.metadata, occurrenceKey)));
  return ledger.transactions.flatMap(txn => {
    const key = getTxnMeta(txn.metadata, scheduleKey);
    if (!key || recorded.has(key) || txn.date >= start || txn.generatedPad || !isBalanced(txn)) return [];
    recorded.add(key);
    const date = month + "-" + txn.date.slice(-2);
    return [{ txn, key, date: date > end ? end : date }];
  });
}

export function canSaveOccurrence(ledger: LedgerData, original: Transaction | undefined, draftKey: string | undefined,
  date: string, period: { start: string; end: string }) {
  const key = draftKey || getTxnMeta(original?.metadata, occurrenceKey);
  const month = date.slice(0, 7);
  if (!key || original?.date.slice(0, 7) === month) return true;
  // Only historical entries can outlive the schedule. Stale drafts cannot.
  if (original && !ledger.transactions.some(t => getTxnMeta(t.metadata, scheduleKey) === key)) return true;
  return date >= period.start && date <= period.end && monthlyDrafts(ledger, month).some(draft => draft.key === key);
}
