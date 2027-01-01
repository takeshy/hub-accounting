/**
 * Fiscal year calculation and year-end carry-forward.
 */

import { amountFields } from "./amount";
import { LedgerData, Account, Directive, LedgerTemplate } from "../types";
import { uid, localDate } from "../format";
import {
  bookHeader, isHousehold, createEmptyLedger,
  exactBalances,
  getAccountType,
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

export function defaultTemplate(currency: string): LedgerTemplate {
  return currency === "JPY" ? "japan_sole_proprietor" : "default";
}

export function createFiscalLedger(path: string, startMonth: number, currency: string, template = defaultTemplate(currency)) {
  const year = ledgerFiscalYear(path, null, startMonth);
  const { start } = getFiscalYearRange(year, startMonth);
  return createEmptyLedger(currency, template, start);
}

/** Get the file name for a fiscal year */
export function getFiscalYearFileName(year: number, directory: string, template?: LedgerTemplate): string {
  const folder = directory.trim().replace(/^\/+|\/+$/g, "");
  return `${folder ? folder + "/" : ""}${template === "household" ? "household/" : ""}${year}.beancount`;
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
  const balances = exactBalances(oldLedger, end);
  const currencies = [...new Set([currency, ...Array.from(balances.values()).flatMap(units => [...units.keys()])])];
  const nonzero = new Set([...balances].filter(([, units]) => [...units.values()].some(v => !v.eq(0))).map(([name]) => name));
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
    ...bookHeader(currency, isHousehold(oldLedger)),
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
    for (const [account, units] of balances) {
      if (getAccountType(account) !== type) continue;
      // The balancing legs already close the year's income into opening capital.
      if (account === equityAccount) continue;
      for (const [unit, amount] of units) {
        if (amount.eq(0)) continue;
        const txn = {
          id: uid(),
          date: start,
          flag: "*" as const,
          narration: `繰越 ${account}`,
          postings: [
            { account, ...amountFields(amount), currency: unit },
            { account: equityAccount, ...amountFields(amount.times(-1)), currency: unit },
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
