/**
 * Ledger engine: balance calculation, validation, transaction operations.
 */

import {
  LedgerData,
  Transaction,
  Account,
  AccountBalance,
  LedgerError,
  AccountType,
  ACCOUNT_TYPES,
  Directive,
  BalanceDirective,
  PadDirective,
  LedgerTemplate,
} from "../types";
import Big from "big.js";
import { amountFields, decimalAmount } from "./amount";
import { uid, localDate } from "../format";

/** Extract account type from full account name */
export function getAccountType(name: string): AccountType | null {
  const prefix = name.split(":")[0];
  return ACCOUNT_TYPES.includes(prefix as AccountType) ? (prefix as AccountType) : null;
}

function postingSums(txn: Pick<Transaction, "postings">) {
  const sums = new Map<string, Big>();
  for (const p of txn.postings) {
    if (p.amount === null) continue;
    const unit = p.currency || "???";
    sums.set(unit, decimalAmount(p).plus(sums.get(unit) ?? 0));
  }
  return sums;
}

export function isBalanced(txn: Pick<Transaction, "postings">): boolean {
  if (txn.postings.length < 2 || txn.postings.some(p => p.amount !== null && !Number.isFinite(p.amount))) return false;
  const missing = txn.postings.filter(p => p.amount === null).length;
  const sums = postingSums(txn);
  if (missing) return missing === 1 && sums.size === 1;
  return [...sums.values()].every(sum => sum.eq(0));
}

export function autoBalance(txn: Transaction): Transaction {
  if (!txn.postings.some(p => p.amount === null) || !isBalanced(txn)) return txn;
  const [[currency, sum]] = postingSums(txn);
  const postings = txn.postings.map(p => p.amount === null
    ? { ...p, ...amountFields(sum.times(-1)), currency } : p);
  return { ...txn, postings };
}

export function exactBalances(ledger: LedgerData, upToDate?: string) {
  const balances = new Map<string, Map<string, Big>>();
  for (const txn of ledger.transactions) {
    if (upToDate && txn.date > upToDate) continue;
    for (const p of autoBalance(txn).postings) {
      if (p.amount === null) continue;
      const units = balances.get(p.account) ?? new Map<string, Big>();
      const unit = p.currency || "???";
      units.set(unit, decimalAmount(p).plus(units.get(unit) ?? 0));
      balances.set(p.account, units);
    }
  }
  return balances;
}

/** Calculate balances for all accounts up to a given date (inclusive) */
export function calculateBalances(
  ledger: LedgerData,
  upToDate?: string
): AccountBalance[] {
  const balances = exactBalances(ledger, upToDate);
  const result: AccountBalance[] = [];
  for (const [account, balMap] of balances) {
    const balObj: Record<string, number> = {};
    for (const [cur, amt] of balMap) {
      balObj[cur] = amt.toNumber();
    }
    result.push({ account, balances: balObj });
  }

  return result.sort((a, b) => a.account.localeCompare(b.account));
}

/** Shift YYYY-MM-DD string by day delta */
function shiftDate(date: string, deltaDays: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

/** Get balances grouped by account type */
export function getBalancesByType(
  balances: AccountBalance[]
): Record<AccountType, AccountBalance[]> {
  const result: Record<AccountType, AccountBalance[]> = {
    Assets: [],
    Liabilities: [],
    Income: [],
    Expenses: [],
    Equity: [],
  };

  for (const ab of balances) {
    const type = getAccountType(ab.account);
    if (type) {
      result[type].push(ab);
    }
  }

  return result;
}

/** Sum balances for a group of accounts (single currency) */
export function sumBalances(
  accountBalances: AccountBalance[],
  currency: string
): number {
  return accountBalances.reduce((sum, ab) => sum.plus(ab.balances[currency] ?? 0), new Big(0)).toNumber();
}

function subtreeBalance(ledger: LedgerData, date: string, account: string, currency: string): Big {
  let sum = new Big(0);
  for (const [name, units] of exactBalances(ledger, shiftDate(date, -1))) {
    if (name === account || name.startsWith(account + ":")) sum = sum.plus(units.get(currency) ?? 0);
  }
  return sum;
}

export function activeOn(account: Account, date: string): boolean {
  return account.openDate <= date && (!account.closeDate || date <= account.closeDate);
}

/** Validate a ledger and return errors */
export function validate(ledger: LedgerData): LedgerError[] {
  const errors: LedgerError[] = [];
  const accounts = new Map(ledger.accounts.map(a => [a.name, a]));
  // Check transactions
  for (const txn of ledger.transactions) {
    // Check balance
    if (!isBalanced(txn)) {
      errors.push({
        message: `Unbalanced transaction on ${txn.date}: "${txn.narration}"`,
        severity: "error",
      });
    }

    // Check accounts exist
    for (const p of txn.postings) {
      const account = accounts.get(p.account);
      if (!account) {
        errors.push({
          message: `Account "${p.account}" used in transaction on ${txn.date} is not opened`,
          severity: "warning",
        });
      }
      if (account && txn.date < account.openDate) {
        errors.push({
          messageKey: "error.beforeOpen",
          messageArgs: [p.account, account.openDate, txn.date],
          transactionId: txn.id,
          message: `Account "${p.account}" opens on ${account.openDate} but was used on ${txn.date}`,
          severity: "error",
        });
      }
      const closeDate = account?.closeDate;
      if (closeDate && txn.date > closeDate) {
        errors.push({
          message: `Account "${p.account}" was closed on ${closeDate} but used on ${txn.date}`,
          severity: "error",
        });
      }
    }
  }

  // Check balance assertions
  for (const [directiveIndex, dir] of ledger.directives.entries()) {
    if (dir.type === "balance") {
      // Beancount's balance directive is evaluated at the beginning of the day.
      const actual = subtreeBalance(ledger, dir.date, dir.account, dir.currency).toFixed();
      const expected = decimalAmount(dir).toFixed();
      if (actual !== expected) {
        errors.push({
          message: `Balance assertion failed for ${dir.account} on ${dir.date}: expected ${expected} ${dir.currency}, got ${actual} ${dir.currency}`,
          directiveIndex,
          messageKey: "error.balanceAssertion",
          messageArgs: [dir.account, dir.date, expected, dir.currency, actual],
          severity: "error",
        });
      }
    }
  }

  return errors;
}

/** Merge parse-time errors with current validation results */
export function refreshErrors(ledger: LedgerData): LedgerData {
  ledger = processPadDirectives(ledger);
  const parseErrors = ledger.errors.filter((error) => error.line !== undefined);
  const validationErrors = validate({ ...ledger, errors: [] });
  return {
    ...ledger,
    errors: [...parseErrors, ...validationErrors],
  };
}

/** Add a transaction to a ledger (returns a new LedgerData) */
export function addTransaction(
  ledger: LedgerData,
  txn: Omit<Transaction, "id">
): LedgerData {
  const newTxn: Transaction = { ...txn, id: uid() };
  const newTransactions = [...ledger.transactions, newTxn].sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  const newDirectives: Directive[] = [...ledger.directives, { type: "transaction", data: newTxn }];

  return refreshErrors({
    ...ledger,
    transactions: newTransactions,
    directives: newDirectives,
  });
}

/** Remove a transaction from a ledger */
export function removeTransaction(ledger: LedgerData, txnId: string): LedgerData {
  return refreshErrors({
    ...ledger,
    transactions: ledger.transactions.filter((t) => t.id !== txnId),
    directives: ledger.directives.filter(
      (d) => !(d.type === "transaction" && d.data.id === txnId)
    ),
  });
}

/** Update a transaction in a ledger */
export function updateTransaction(
  ledger: LedgerData,
  txnId: string,
  updates: Partial<Omit<Transaction, "id">>
): LedgerData {
  const newTransactions = ledger.transactions.map((t) =>
    t.id === txnId ? { ...t, ...updates } : t
  );
  const newDirectives = ledger.directives.map((d) =>
    d.type === "transaction" && d.data.id === txnId
      ? { ...d, data: { ...d.data, ...updates } }
      : d
  );

  return refreshErrors({
    ...ledger,
    transactions: newTransactions.sort((a, b) => a.date.localeCompare(b.date)),
    directives: newDirectives,
  });
}

/** Add an account to a ledger */
export function addAccount(
  ledger: LedgerData,
  account: Account
): LedgerData {
  if (ledger.accounts.find((a) => a.name === account.name)) {
    return ledger; // Already exists
  }

  return refreshErrors({
    ...ledger,
    accounts: [...ledger.accounts, account].sort((a, b) => a.name.localeCompare(b.name)),
    directives: [
      ...ledger.directives,
      { type: "open", date: account.openDate, account: account.name, currencies: account.currencies },
    ],
  });
}

/** Add a balance assertion directive to a ledger */
export function addBalanceDirective(
  ledger: LedgerData,
  directive: Omit<BalanceDirective, "type">
): LedgerData {
  return refreshErrors({
    ...ledger,
    directives: [
      ...ledger.directives,
      { type: "balance", ...directive },
    ],
  });
}

// Re-reading a file creates new directive objects. An old array position may
// now belong to a different assertion, even when the directive type matches.
export function updateBalanceDirective(
  ledger: LedgerData, original: BalanceDirective, replacement: BalanceDirective,
): LedgerData | null {
  if (!ledger.directives.includes(original)) return null;
  return refreshErrors({
    ...ledger,
    directives: ledger.directives.map(dir => dir === original
      ? { ...replacement, inlineComment: dir.inlineComment } : dir),
  });
}

/**
 * Process pad directives: generate padding transactions to fill the gap
 * between the current account balance and the next balance assertion.
 *
 * Based on go-beancount's pkg/validation/pad:
 * For each pad directive, find the next balance assertion for the same account.
 * Generate a transaction on the pad date that moves the account balance
 * to match the balance assertion amount.
 */
export function processPadDirectives(ledger: LedgerData): LedgerData {
  const padDirectives = ledger.directives.filter(
    (d): d is PadDirective => d.type === "pad"
  );

  if (padDirectives.length === 0) return ledger;

  const result = {
    ...ledger,
    transactions: ledger.transactions.filter((txn) => !txn.generatedPad),
  };

  const assertions = ledger.directives.filter((d): d is BalanceDirective => d.type === "balance")
    .sort((a, b) => a.date.localeCompare(b.date));
  const applied = new Map<PadDirective, Set<string>>();
  padDirectives.sort((a, b) => b.date.localeCompare(a.date));
  for (const nextBalance of assertions) {
    const pad = padDirectives.find((p) => p.account === nextBalance.account && p.date < nextBalance.date);
    if (!pad) continue;
    const currencies = applied.get(pad) ?? new Set<string>();
    if (currencies.has(nextBalance.currency)) continue;
    currencies.add(nextBalance.currency);
    applied.set(pad, currencies);
    const current = subtreeBalance(result, nextBalance.date, pad.account, nextBalance.currency);
    const diff = decimalAmount(nextBalance).minus(current);
    if (diff.eq(0)) continue;

    const txn: Transaction = {
      id: uid(),
      generatedPad: true,
      date: pad.date,
      flag: "*",
      narration: `Pad adjustment for ${pad.account}`,
      postings: [
        { account: pad.account, ...amountFields(diff), currency: nextBalance.currency },
        { account: pad.padAccount, ...amountFields(diff.times(-1)), currency: nextBalance.currency },
      ],
      tags: ["pad"],
      links: [],
    };

    result.transactions.push(txn);
  }

  return result;
}

/** Japan sole proprietor account definitions (青色申告決算書準拠) */
function japanSoleProprietorAccounts(openDate: string, cur: string): Account[] {
  const a = (name: string, type: AccountType): Account => ({
    name, type, openDate, currencies: [cur],
  });
  return [
    // 資産
    a("Assets:Cash", "Assets"),
    a("Assets:OrdinaryDeposit", "Assets"),
    a("Assets:AccountsReceivable", "Assets"),
    // 負債
    a("Liabilities:AccountsPayable", "Liabilities"),
    a("Liabilities:AccruedLiabilities", "Liabilities"),
    a("Liabilities:WithholdingTax", "Liabilities"),
    a("Liabilities:Borrowings", "Liabilities"),
    // 収益
    a("Income:Sales", "Income"),
    a("Income:OtherIncome", "Income"),
    // 費用
    a("Expenses:Purchases", "Expenses"),
    a("Expenses:Salary", "Expenses"),
    a("Expenses:Outsourcing", "Expenses"),
    a("Expenses:Rent", "Expenses"),
    a("Expenses:Utilities", "Expenses"),
    a("Expenses:Travel", "Expenses"),
    a("Expenses:Communication", "Expenses"),
    a("Expenses:Advertising", "Expenses"),
    a("Expenses:Entertainment", "Expenses"),
    a("Expenses:Insurance", "Expenses"),
    a("Expenses:Repairs", "Expenses"),
    a("Expenses:Supplies", "Expenses"),
    a("Expenses:Depreciation", "Expenses"),
    a("Expenses:Welfare", "Expenses"),
    a("Expenses:PackagingShipping", "Expenses"),
    a("Expenses:TaxesDues", "Expenses"),
    a("Expenses:Fees", "Expenses"),
    a("Expenses:Interest", "Expenses"),
    a("Expenses:Miscellaneous", "Expenses"),
    // 純資産
    a("Equity:OpeningCapital", "Equity"),
    a("Equity:OwnerDraw", "Equity"),
    a("Equity:OwnerContribution", "Equity"),
  ];
}

// A comment keeps the file compatible with Beancount, even if accounts are renamed.
const householdMarker = "; accounting-book: household";

export function isHousehold(ledger: LedgerData) {
  return ledger.directives.some(d => d.type === "comment" && d.text.trim() === householdMarker);
}

export function bookHeader(currency: string, household: boolean): Directive[] {
  const header: Directive[] = [{ type: "option", key: "operating_currency", value: currency }];
  if (household) header.push({ type: "comment", text: householdMarker });
  return header;
}

/** Create an empty ledger */
export function createEmptyLedger(defaultCurrency: string, template: LedgerTemplate = "default", openDate = localDate().slice(0, 4) + "-01-01"): LedgerData {
  const defaultAccounts: Account[] = template === "japan_sole_proprietor"
    ? japanSoleProprietorAccounts(openDate, defaultCurrency)
    : [
    { name: "Assets:Bank", type: "Assets", openDate, currencies: [defaultCurrency] },
    { name: "Assets:Cash", type: "Assets", openDate, currencies: [defaultCurrency] },
    { name: "Liabilities:CreditCard", type: "Liabilities", openDate, currencies: [defaultCurrency] },
    { name: "Income:Salary", type: "Income", openDate, currencies: [defaultCurrency] },
    { name: "Expenses:Food", type: "Expenses", openDate, currencies: [defaultCurrency] },
    { name: "Expenses:Transport", type: "Expenses", openDate, currencies: [defaultCurrency] },
    { name: "Expenses:Housing", type: "Expenses", openDate, currencies: [defaultCurrency] },
    { name: "Expenses:Utilities", type: "Expenses", openDate, currencies: [defaultCurrency] },
    { name: "Expenses:Other", type: "Expenses", openDate, currencies: [defaultCurrency] },
    { name: "Equity:Opening-Balances", type: "Equity", openDate, currencies: [defaultCurrency] },
  ];

  if (template === "household") {
    for (const name of [
      "Assets:ElectronicMoney", "Income:OtherIncome", "Expenses:Communication", "Expenses:DailyGoods",
      "Expenses:Medical", "Expenses:Education", "Expenses:Clothing", "Expenses:Leisure",
      "Expenses:PersonalInsurance", "Equity:BusinessTransfer",
    ]) {
      defaultAccounts.push({ name, type: getAccountType(name)!, openDate, currencies: [defaultCurrency] });
    }
  }
  const directives: Directive[] = [
    ...bookHeader(defaultCurrency, template === "household"),
    ...defaultAccounts.map(
      (a): Directive => ({
        type: "open",
        date: a.openDate,
        account: a.name,
        currencies: a.currencies,
      })
    ),
  ];

  return refreshErrors({
    directives,
    options: { operating_currency: defaultCurrency },
    accounts: defaultAccounts,
    transactions: [],
    errors: [],
  });
}
