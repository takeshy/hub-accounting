import type { LedgerData, Transaction } from "../types";
import { refreshErrors } from "./ledger";

export interface Period { start: string; end: string }

/** One decision per actual entry, even when several postings share the same account. */
export function earlyTransactions(ledger: LedgerData) {
  const ids = new Set(ledger.errors.filter(e => e.messageKey === "error.beforeOpen").map(e => e.transactionId));
  return ledger.transactions.filter(txn => ids.has(txn.id)).sort((a, b) => a.date.localeCompare(b.date));
}

type Entry = Pick<Transaction, "date" | "postings" | "generatedPad">;

export function openingReview(ledger: LedgerData, period: Period, txn: Entry) {
  const used = new Set(txn.postings.map(p => p.account));
  const rows = ledger.accounts.filter(a => used.has(a.name) && a.openDate > txn.date)
    .map(({ name, type, openDate }) => ({
      name, type, openDate, transactionDate: txn.date,
      sameDateCount: ledger.accounts.filter(a => a.openDate === openDate).length,
    }));
  const blocked = txn.date < period.start || txn.date > period.end ? "opening.outside"
    : txn.generatedPad || rows.some(row => {
      const opens = ledger.directives.filter(d => d.type === "open" && d.account === row.name);
      return opens.length !== 1 || opens[0].type !== "open" || opens[0].date !== row.openDate ||
        ledger.directives.some(d => d.type === "close" && d.account === row.name && d.date < row.openDate);
    }) ? "opening.manual" : undefined;
  return { rows, blocked };
}

/** Recompute the allowed change locally. A model never supplies a date or a directive. */
export function fixOpeningDates(ledger: LedgerData, period: Period, txn: Transaction) {
  if (!ledger.transactions.includes(txn)) return;
  return advanceOpeningDates(ledger, period, txn);
}

/** Also used by the entry form after explicit confirmation, before adding or replacing a transaction. */
export function advanceOpeningDates(ledger: LedgerData, period: Period, txn: Entry) {
  const { rows, blocked } = openingReview(ledger, period, txn);
  if (blocked || !rows.length) return;
  const names = new Set(rows.map(row => row.name));
  return refreshErrors({
    ...ledger,
    accounts: ledger.accounts.map(a => names.has(a.name) ? { ...a, openDate: txn.date } : a),
    directives: ledger.directives.map(d => d.type === "open" && names.has(d.account) ? { ...d, date: txn.date } : d),
  });
}
