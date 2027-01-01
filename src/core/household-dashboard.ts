import Big from "big.js";
import type { LedgerData } from "../types";
import { decimalAmount } from "./amount";
import { autoBalance, getAccountType } from "./ledger";
import { monthsInRange } from "./reports";
import type { generateTagReport } from "./tag-report";
import { monthRange } from "./workflows";
import { postingTag } from "./posting-tags";

/** Start on a populated month when opening an older file or catching up on entries. */
export function householdPeriod(ledger: LedgerData, year: { start: string; end: string }, today: string) {
  let latest = "";
  for (const { date } of ledger.transactions) {
    if (date >= year.start && date <= year.end && date <= today && date > latest) latest = date;
  }
  const fallback = today < year.start ? year.start : today > year.end ? year.end : today;
  return monthRange((latest || fallback).slice(0, 7));
}

function periods(from: string, to: string, daily: boolean) {
  if (from > to) return [];
  if (!daily) return monthsInRange(from, to);
  const dates: string[] = [];
  for (let day = Number(from.slice(8)); day <= Number(to.slice(8)); day++) {
    dates.push(from.slice(0, 8) + String(day).padStart(2, "0"));
  }
  return dates;
}

/** Use the category's first-tag rows so the graph and the expanded detail always agree. */
export function spendingTrend(dates: string[], daily: boolean, rows: ReturnType<typeof generateTagReport>["rows"]) {
  const totals = new Map<string, Big>();
  for (const row of rows) {
    for (const { transaction, amount } of row.entries) {
      const date = daily ? transaction.date : transaction.date.slice(0, 7);
      totals.set(date, new Big(amount).plus(totals.get(date) ?? 0));
    }
  }
  let cumulative = new Big(0);
  return dates.map(date => {
    const amount = totals.get(date) ?? new Big(0);
    cumulative = cumulative.plus(amount);
    return { amount: amount.toNumber(), value: (daily ? cumulative : amount).toNumber() };
  });
}

/** Flows start at the selected date. Assets and signed liabilities include prior balances. */
export function householdDashboard(ledger: LedgerData, from: string, to: string, currency: string) {
  const daily = from.slice(0, 7) === to.slice(0, 7);
  const zero = new Big(0);
  const buckets = new Map(periods(from, to, daily).map(date =>
    [date, { income: zero, expenses: zero, worth: zero }]));
  const amounts = new Map<string, Big>();
  const byTag = new Map<string, Map<string, Big>>();
  let worth = zero;
  let active = false;
  for (const txn of ledger.transactions) {
    if (txn.date > to) continue;
    const bucket = buckets.get(daily ? txn.date : txn.date.slice(0, 7));
    for (const p of autoBalance(txn).postings) {
      if (p.amount === null || p.currency !== currency) continue;
      const type = getAccountType(p.account);
      const amount = decimalAmount(p);
      if (type === "Assets" || type === "Liabilities") {
        if (txn.date < from) worth = worth.plus(amount);
        else if (bucket) bucket.worth = bucket.worth.plus(amount);
      }
      if (txn.date < from || !bucket) continue;
      active = true;
      if (type === "Income") bucket.income = bucket.income.minus(amount);
      if (type === "Expenses") {
        bucket.expenses = bucket.expenses.plus(amount);
        // Group subaccounts with their parent, just like the tag report's account filter.
        const category = p.account.split(":", 2).join(":");
        amounts.set(category, amount.plus(amounts.get(category) ?? 0));
        const tags = byTag.get(category) ?? new Map<string, Big>();
        const tag = postingTag(p) || txn.tags[0] || "";
        tags.set(tag, amount.plus(tags.get(tag) ?? 0));
        byTag.set(category, tags);
      }
    }
  }

  let income = zero;
  let expenses = zero;
  const trend = Array.from(buckets, ([date, b]) => {
    income = income.plus(b.income);
    expenses = expenses.plus(b.expenses);
    worth = worth.plus(b.worth);
    return {
      date, income: b.income.toNumber(), expenses: b.expenses.toNumber(),
      balance: b.income.minus(b.expenses).toNumber(), spent: expenses.toNumber(), worth: worth.toNumber(),
    };
  });
  const balance = income.minus(expenses);
  // A negative category (net refund) cannot be represented by a slice of a pie.
  const canDrawRing = expenses.gt(0) && [...amounts.values()].every(v => v.gte(0));
  const categories = [...amounts].sort((a, b) => b[1].cmp(a[1])).map(([account, amount]) => ({
    account, amount: amount.toNumber(), tagged: [...byTag.get(account)!.keys()].some(Boolean),
    byTag: new Map([...byTag.get(account)!].map(([tag, value]) => [tag, value.toNumber()])),
    percentage: canDrawRing ? amount.times(100).div(expenses).toNumber() : null,
  }));
  return {
    active, daily, trend, categories, canDrawRing,
    income: income.toNumber(), expenses: expenses.toNumber(), balance: balance.toNumber(),
    savingsRate: income.gt(0) ? balance.times(100).div(income).round(1).toNumber() : null,
    worth: worth.toNumber(),
  };
}
