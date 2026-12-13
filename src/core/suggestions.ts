import type { LedgerData } from "../types";
import type { ParsedRow } from "./csv-import";
import { applyClassifyRules } from "./classify";
import { activeOn, autoBalance, isBalanced } from "./ledger";

export interface BankRule {
  ledger: string;
  bank: string;
  currency: string;
  withdrawal: boolean;
  description: string;
  account: string;
}

const normalized = (s: string) => s.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

// Card refunds can appear as negative withdrawals. Use the bank posting's sign.
const isOutflow = (row: ParsedRow) => row.deposit - row.withdrawal < 0;

export function rememberedRules(rows: (ParsedRow & { remember?: boolean })[], ledger: string, bank: string, currency: string): BankRule[] {
  return rows.filter(r => r.enabled && r.remember && normalized(r.description)).map(r => ({
    ledger, bank, currency, withdrawal: isOutflow(r), description: r.description, account: r.counterpartAccount,
  }));
}

export function mergeRules(rules: BankRule[], additions: BankRule[]) {
  const key = (r: BankRule) => JSON.stringify([r.ledger, r.bank, r.currency, r.withdrawal, normalized(r.description)]);
  return [...new Map([...rules, ...additions].map(r => [key(r), r])).values()];
}

export function suggestAccounts(ledger: LedgerData, rows: ParsedRow[], bank: string, currency: string, rules: BankRule[]) {
  const history = new Map<string, Set<string>>();
  const key = (text: string, withdrawal: boolean) => JSON.stringify([normalized(text), withdrawal]);
  for (const txn of ledger.transactions) {
    if (txn.generatedPad || txn.flag !== "*" || txn.postings.length !== 2 || !isBalanced(txn)) continue;
    const postings = autoBalance(txn).postings;
    const leg = postings.find(p => p.account === bank && p.currency === currency);
    const other = postings.find(p => p.account !== bank && p.currency === currency);
    if (!leg?.amount || !other) continue;
    for (const text of [txn.narration, txn.payee]) {
      if (!text) continue;
      const k = key(text, leg.amount < 0);
      const choices = history.get(k) ?? new Set<string>();
      choices.add(other.account);
      history.set(k, choices);
    }
  }

  const suggestions = new Map<ParsedRow, string>();
  for (const withdrawal of [true, false]) {
    const group = rows.filter(r => normalized(r.description) && isOutflow(r) === withdrawal);
    const patterns = rules.filter(r => r.bank === bank && r.currency === currency && r.withdrawal === withdrawal)
      .map(r => ({
        narrationRegex: "^" + normalized(r.description).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$",
        account: r.account,
      }));
    const matched = applyClassifyRules(group.map(r => ({ ...r, narration: normalized(r.description), counterpartAccount: "" })), patterns);
    matched.forEach((r, i) => { if (r.counterpartAccount) suggestions.set(group[i], r.counterpartAccount); });
  }
  const accounts = new Map(ledger.accounts.map(a => [a.name, a]));
  return rows.map(row => {
    const rule = suggestions.get(row);
    const past = history.get(key(row.description, isOutflow(row)));
    const account = accounts.get(rule ?? (past?.size === 1 ? [...past][0] : ""));
    if (!normalized(row.description) || !account || account.name === bank || !activeOn(account, row.date) ||
      (account.currencies.length && !account.currencies.includes(currency))) return row;
    return { ...row, counterpartAccount: account.name, suggestion: rule ? "rule" : "history" };
  });
}
