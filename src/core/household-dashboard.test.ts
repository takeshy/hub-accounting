import { describe, expect, it } from "vitest";
import { householdDashboard, householdPeriod, spendingTrend } from "./household-dashboard";
import { parse } from "./parser";
import { generateTagReport } from "./tag-report";

const ledger = parse(`
2026-01-01 * "Opening"
  Assets:Bank  50000 JPY
  Equity:Opening-Balances
2026-01-31 * "Salary"
  Assets:Bank  100000 JPY
  Income:Salary
2026-02-02 * "Card purchase" #out #family
  Expenses:Food  2000 JPY
  Expenses:DailyGoods  500 JPY
  Liabilities:CreditCard
2026-02-03 * "Transfer"
  Assets:Cash  30000 JPY
  Assets:Bank
2026-02-04 * "Card payment"
  Liabilities:CreditCard  2500 JPY
  Assets:Bank
2026-02-05 * "Groceries" #home
  Expenses:Food:Fruit  1500 JPY
  Assets:Cash
2026-02-06 * "Household share paid by business"
  Expenses:Communication  7001 JPY
  Equity:BusinessTransfer
2026-02-07 * "Overseas"
  Expenses:Other  2.55 USD
  Assets:Wallet
2026-02-20 * "Pay"
  Assets:Bank  50000 JPY
  Income:Salary
2026-03-04 * "Refund"
  Assets:Cash  500 JPY
  Expenses:DailyGoods
`);

describe("household dashboard", () => {
  it("starts on the latest recorded month within the ledger year", () => {
    const year = { start: "2026-01-01", end: "2026-12-31" };
    expect(householdPeriod(ledger, year, "2026-02-23")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(householdPeriod(ledger, year, "2027-04-13").start).toBe("2026-03-01");
    expect(householdPeriod(parse(""), year, "2026-05-11").start).toBe("2026-05-01");
  });

  it("tracks daily spending and net assets separately from transfers, debt settlement and business equity", () => {
    const d = householdDashboard(ledger, "2026-02-01", "2026-02-20", "JPY");
    expect(d).toMatchObject({ income: 50000, expenses: 11001, balance: 38999, savingsRate: 78, worth: 196000 });
    expect(d.trend).toHaveLength(20);
    expect(d.trend[0]).toMatchObject({ spent: 0, worth: 150000 });
    expect(d.trend[1]).toMatchObject({ expenses: 2500, spent: 2500, worth: 147500 });
    expect(d.trend[3]).toMatchObject({ expenses: 0, spent: 2500, worth: 147500 });
    expect(d.trend[5]).toMatchObject({ expenses: 7001, spent: 11001, worth: 146000 });
    expect(d.categories.map(row => row.amount)).toEqual([7001, 3500, 500]);
    expect(d.categories.reduce((sum, row) => sum + row.percentage!, 0)).toBeCloseTo(100);
    const food = generateTagReport(ledger, "2026-02-01", "2026-02-20", "JPY", "Expenses", "Expenses:Food", true);
    expect(food.rows.reduce((sum, row) => sum + row.amount, 0)).toBe(d.categories[1].amount);
  });

  it("includes partial months, rolls prior assets forward and stops at the end date", () => {
    const d = householdDashboard(ledger, "2026-01-31", "2026-02-04", "JPY");
    expect(d.daily).toBe(false);
    expect(d.trend.map(r => [r.date, r.balance, r.worth])).toEqual([
      ["2026-01", 100000, 150000], ["2026-02", -2500, 147500],
    ]);
    expect(d.savingsRate).toBe(97.5);
    const empty = householdDashboard(ledger, "2026-02-11", "2026-02-12", "JPY");
    expect(empty).toMatchObject({ active: false, worth: 146000, income: 0, expenses: 0, savingsRate: null });
    expect(householdDashboard(ledger, "2026-03-05", "2026-03-01", "JPY").trend).toEqual([]);
  });

  it("selects one tag or an entire category for daily cumulative and monthly spending", () => {
    const report = generateTagReport(ledger, "2026-01-01", "2026-03-31", "JPY", "Expenses", "Expenses:Food", true);
    const dates = ["2026-02-02", "2026-02-03", "2026-02-04", "2026-02-05"];
    expect(spendingTrend(dates, true, report.rows).map(p => p.value)).toEqual([2000, 2000, 2000, 3500]);
    expect(spendingTrend(dates, true, report.rows.filter(row => row.tag === "out"))[3]).toEqual({ amount: 0, value: 2000 });
    expect(spendingTrend(["2026-01", "2026-02", "2026-03"], false, report.rows).map(p => p.value)).toEqual([0, 3500, 0]);
  });

  it("handles refunds, missing income and a single day without misleading percentages", () => {
    const d = householdDashboard(ledger, "2026-03-04", "2026-03-04", "JPY");
    expect(d.trend).toHaveLength(1);
    expect(d).toMatchObject({ canDrawRing: false, expenses: -500, balance: 500, savingsRate: null });
    expect(d.categories[0].percentage).toBeNull();
    expect(householdDashboard(ledger, "2026-02-07", "2026-02-07", "USD").expenses).toBe(2.55);
  });

  it("preserves decimal precision, negative saving rates and leap years", () => {
    const d = householdDashboard(parse(`
2024-02-29 * "Test"
  Expenses:Food  0.1 USD
  Expenses:Food  0.2 USD
  Income:Other  -0.2 USD
  Assets:Cash
`), "2024-02-01", "2024-02-29", "USD");
    expect(d).toMatchObject({ expenses: 0.3, balance: -0.1, savingsRate: -50 });
    expect(d.trend).toHaveLength(29);
  });
});
