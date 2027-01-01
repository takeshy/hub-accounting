import Big from "big.js";
import type { LedgerData } from "../types";
import { getFiscalYear, getFiscalYearRange } from "./fiscal";
import type { householdDashboard } from "./household-dashboard";
import { comparisonChange } from "./reports";
import { monthRange } from "./workflows";

export type Period = { start: string; end: string };
export type ComparisonMode = "month" | "year" | "off";

export function comparisonPeriods(selected: Period, mode: ComparisonMode, startMonth: number, cutoff?: string) {
  const { start, end } = selected;
  const single = start.slice(0, 7) === end.slice(0, 7);
  const fiscal = getFiscalYearRange(getFiscalYear(start, startMonth), startMonth);
  const annual = start === fiscal.start && end === fiscal.end;
  const limited = !!cutoff && start <= cutoff && cutoff < end;
  const current = { start, end: limited ? cutoff : end };
  const offset = single && mode === "month" ? -1 : -12;
  const label = offset === -1 ? "compare.month" : single ? "compare.yearAgo" : annual ? "compare.year" : "compare.samePeriod";
  if (mode === "off" || start > end || !/^[1-9]\d{3}-\d\d-\d\d$/.test(start) ||
      !/^[1-9]\d{3}-\d\d-\d\d$/.test(end)) {
    return { current, previous: undefined, single, label };
  }
  // A whole month compares with a whole month. A cutoff compares equal day numbers.
  const shift = (date: string, last: boolean) => {
    const month = date.slice(0, 7);
    const shifted = monthRange(month, offset);
    if (last && !limited && date === monthRange(month).end) return shifted.end;
    const day = shifted.start.slice(0, 8) + date.slice(8);
    return day > shifted.end ? shifted.end : day;
  };
  const previous = { start: shift(start, false), end: shift(current.end, true) };
  return { current, previous, single, label };
}

/** Prefer the open file when it already contains the requested period. */
export function periodSource(path: string, ledger: LedgerData, period: Period, startMonth: number) {
  if (ledger.transactions.some(txn => txn.date >= period.start && txn.date <= period.end)) return path;
  const year = getFiscalYear(period.start, startMonth);
  if (!Number.isFinite(year) || year !== getFiscalYear(period.end, startMonth)) return path;
  return path.replace(/(^|\/)\d{4}(\.(?:beancount|bean|ledger))$/i, (_, prefix: string, suffix: string) => prefix + year + suffix);
}

export function change(current: number, previous: number) {
  return comparisonChange(new Big(current), new Big(previous));
}

type Categories = ReturnType<typeof householdDashboard>["categories"];

/** Include discontinued categories and tags as well as new ones. */
export function spendingChanges(current: Categories, previous: Categories) {
  function match(left: Map<string, number>, right: Map<string, number>) {
    return [...new Set([...left.keys(), ...right.keys()])].map(name => {
      const value = left.get(name) ?? 0;
      const old = right.get(name) ?? 0;
      return { name, value, old, ...change(value, old) };
    }).sort((a, b) => Math.abs(b.difference) - Math.abs(a.difference) || b.value - a.value);
  }
  const totals = (rows: Categories) => new Map(rows.map(row => [row.account, row.amount]));
  const tags = (rows: Categories, account: string) => rows.find(row => row.account === account)?.byTag ?? new Map<string, number>();
  return match(totals(current), totals(previous)).map(row => ({
    ...row, tags: match(tags(current, row.name), tags(previous, row.name)),
  }));
}
