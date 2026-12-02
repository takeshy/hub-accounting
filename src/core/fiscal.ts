/**
 * Fiscal year calculation and year-end carry-forward.
 */

import { LedgerData, Account, Directive } from "../types";
import { uid, localDate } from "../format";
import {
  calculateBalances,
  getBalancesByType,
  refreshErrors,
} from "./ledger";

/** Get the fiscal year for a given date */
export function getFiscalYear(date: string, startMonth: number): number {
  const [year, month] = date.split("-").map(Number);
  // If before the start month, it belongs to the previous fiscal year
  return month < startMonth ? year - 1 : year;
}

/** Get the date range for a fiscal year */
export function getFiscalYearRange(
  year: number,
  startMonth: number
): { start: string; end: string } {
  const sm = String(startMonth).padStart(2, "0");
  const start = `${year}-${sm}-01`;

  // End is the last day of the month before startMonth in the next year
  // (or same year if startMonth is 1)
  const endYear = startMonth === 1 ? year : year + 1;
  const endMonth = startMonth === 1 ? 12 : startMonth - 1;
  const lastDay = new Date(endYear, endMonth, 0).getDate();
  const em = String(endMonth).padStart(2, "0");
  const end = `${endYear}-${em}-${String(lastDay).padStart(2, "0")}`;

  return { start, end };
}

export function ledgerFiscalYear(fileName: string, ledger: LedgerData | null, startMonth: number): number {
  const year = fileName.match(/(?:^|\/)(\d{4})\.(?:beancount|bean|ledger)$/i)?.[1];
  return year ? Number(year) : getFiscalYear(ledger?.transactions[0]?.date ?? localDate(), startMonth);
}

/** Get the file name for a fiscal year */
export function getFiscalYearFileName(year: number, directory: string): string {
  const folder = directory.trim().replace(/^\/+|\/+$/g, "");
  return folder ? `${folder}/${year}.beancount` : `${year}.beancount`;
}

/**
 * Carry forward balances from old ledger to create a new fiscal year ledger.
 *
 * - Assets/Liabilities/Equity balances are carried forward as opening entries
 * - Income/Expenses are closed (net income transferred to Equity:OpeningCapital)
 */
export function carryForward(
  oldLedger: LedgerData,
  newYear: number,
  startMonth: number,
  currency: string
): LedgerData {
  const { start } = getFiscalYearRange(newYear, startMonth);
  const { end } = getFiscalYearRange(newYear - 1, startMonth);
  const balances = calculateBalances(oldLedger, end);
  const byType = getBalancesByType(balances);
  const currencies = [...new Set([currency, ...balances.flatMap((ab) => Object.keys(ab.balances))])];

  // Reuse accounts from old ledger
  const nonzero = new Set(balances.filter((b) => Object.values(b.balances).some((v) => v !== 0)).map((b) => b.account));
  const accounts: Account[] = oldLedger.accounts
    .filter((a) => !a.closeDate || a.closeDate >= start || nonzero.has(a.name))
    .map((a) => ({
      ...a,
      openDate: a.openDate > start ? a.openDate : start,
      closeDate: a.closeDate && a.closeDate >= start ? a.closeDate : undefined,
    }));

  // Ensure Equity:OpeningCapital exists
  const equityAccount = "Equity:OpeningCapital";
  const capital = accounts.find((a) => a.name === equityAccount);
  if (!capital) {
    accounts.push({
      name: equityAccount,
      type: "Equity",
      openDate: start,
      currencies,
    });
  } else if (capital.currencies.length) {
    capital.currencies = [...new Set([...capital.currencies, ...currencies])];
  }

  const directives: Directive[] = [
    { type: "option", key: "operating_currency", value: currency },
    ...accounts.map(
      (a): Directive => ({
        type: "open",
        date: a.openDate,
        account: a.name,
        currencies: a.currencies,
      })
    ),
  ];

  for (const account of accounts) {
    if (account.closeDate) directives.push({ type: "close", date: account.closeDate, account: account.name });
  }

  // Build opening balance transactions
  const transactions: LedgerData["transactions"] = [];

  // Carry forward each Asset/Liability/Equity account balance
  for (const type of ["Assets", "Liabilities", "Equity"] as const) {
    for (const ab of byType[type]) {
      // The balancing legs already close the year's income into opening capital.
      if (ab.account === equityAccount) continue;
      for (const [unit, amount] of Object.entries(ab.balances)) {
        if (amount === 0) continue;
        const txn = {
          id: uid(),
          date: start,
          flag: "*" as const,
          narration: `繰越 ${ab.account}`,
          postings: [
            { account: ab.account, amount, currency: unit },
            { account: equityAccount, amount: -amount, currency: unit },
          ],
          tags: ["carry-forward"],
          links: [],
        };
        transactions.push(txn);
        directives.push({ type: "transaction", data: txn });
      }
    }
  }

  return refreshErrors({
    directives,
    options: { operating_currency: currency },
    accounts,
    transactions,
    errors: [],
  });
}
