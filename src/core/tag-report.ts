import Big from "big.js";
import type { LedgerData, Transaction } from "../types";
import { decimalAmount } from "./amount";
import { autoBalance } from "./ledger";
import { postingTag } from "./posting-tags";

export type TagScope = "Expenses" | "Income";

interface TagEntry {
  transaction: Transaction;
  amount: number;
}

/** A row tag applies to its own amount, before any whole-transaction tags.
 * Combine subtotals so a tag never lists a receipt twice. */
export function generateTagReport(
  ledger: LedgerData, from: string, to: string, currency: string, scope: TagScope,
  account = "", firstOnly = false,
) {
  const groups = new Map<string, { sum: Big; entries: TagEntry[] }>();
  let total = new Big(0);
  let count = 0;
  let multiple = false;
  for (const txn of ledger.transactions) {
    if (txn.date < from || txn.date > to) continue;
    const subtotals = new Map<string, Big>();
    for (const p of autoBalance(txn).postings) {
      if (p.amount === null || p.currency !== currency || !p.account.startsWith(scope + ":")) continue;
      if (account && p.account !== account && !p.account.startsWith(account + ":")) continue;
      const amount = decimalAmount(p).times(scope === "Income" ? -1 : 1);
      total = total.plus(amount);
      const tag = postingTag(p);
      const tags = new Set(tag ? [tag, ...txn.tags] : txn.tags);
      if (tags.size > 1) multiple = true;
      if (!tags.size) tags.add("");
      for (const name of tags) {
        subtotals.set(name, amount.plus(subtotals.get(name) ?? 0));
        if (firstOnly) break;
      }
    }
    if (!subtotals.size) continue;
    count++;
    for (const [tag, amount] of subtotals) {
      const group = groups.get(tag) ?? { sum: new Big(0), entries: [] };
      group.sum = group.sum.plus(amount);
      group.entries.push({ transaction: txn, amount: amount.toNumber() });
      groups.set(tag, group);
    }
  }
  const rows = [...groups].map(([tag, { sum, entries }]) => ({
    tag, amount: sum.toNumber(),
    percentage: total.gt(0) ? sum.times(100).div(total).round(1).toNumber() : null,
    entries: entries.sort((a, b) => b.transaction.date.localeCompare(a.transaction.date)),
  })).sort((a, b) => b.amount - a.amount || a.tag.localeCompare(b.tag));
  return { total: total.toNumber(), count, multiple, rows };
}
