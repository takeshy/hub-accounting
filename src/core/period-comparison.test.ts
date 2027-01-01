import { describe, expect, it } from "vitest";
import { change, comparisonPeriods, periodSource, spendingChanges } from "./period-comparison";
import { householdDashboard } from "./household-dashboard";
import { parse } from "./parser";
import { monthRange } from "./workflows";

describe("household comparisons", () => {
  it("aligns full months at the end of shorter months and limits both periods to the cutoff", () => {
    const march = monthRange("2024-03");
    expect(comparisonPeriods(march, "month", 1).previous).toEqual(monthRange("2024-02"));
    expect(comparisonPeriods(monthRange("2024-02"), "month", 1).previous).toEqual(monthRange("2024-01"));
    expect(comparisonPeriods(march, "month", 1, "2024-03-15")).toMatchObject({
      current: { start: "2024-03-01", end: "2024-03-15" }, previous: { start: "2024-02-01", end: "2024-02-15" },
    });
    expect(comparisonPeriods(march, "month", 1, "2024-03-30").previous?.end).toBe("2024-02-29");
    expect(comparisonPeriods(monthRange("2026-01"), "month", 1).previous).toEqual(monthRange("2025-12"));
    expect(comparisonPeriods(monthRange("2024-02"), "year", 1).previous).toEqual(monthRange("2023-02"));
    expect(comparisonPeriods(march, "off", 1).previous).toBeUndefined();
  });

  it("matches fiscal years and custom periods across leap days", () => {
    const fiscal = { start: "2023-04-01", end: "2024-03-31" };
    expect(comparisonPeriods(fiscal, "month", 4)).toMatchObject({
      label: "compare.year", previous: { start: "2022-04-01", end: "2023-03-31" },
    });
    expect(comparisonPeriods(fiscal, "year", 4, "2024-02-29").previous?.end).toBe("2023-02-28");
    expect(comparisonPeriods({ start: "2026-04-03", end: "2026-06-20" }, "year", 4)).toMatchObject({
      label: "compare.samePeriod", previous: { start: "2025-04-03", end: "2025-06-20" },
    });
  });

  it("resolves adjacent fiscal years in the same directory and respects a combined ledger", () => {
    const path = "books/home/2026.beancount";
    const empty = parse("");
    const jan = monthRange("2026-01");
    expect(periodSource(path, empty, jan, 4)).toBe("books/home/2025.beancount");
    expect(periodSource(path, empty, jan, 1)).toBe(path);
    expect(periodSource("home.bean", empty, jan, 4)).toBe("home.bean");
    expect(periodSource(path, parse('2026-01-04 * "Prior"\n  Assets:Cash  100 JPY\n  Income:Salary'), jan, 4)).toBe(path);
  });

  it("counts each first tag once, and shows categories and tags that have disappeared", () => {
    const ledger = parse(`
2026-01-01 * "Lunch" #out #family
  Expenses:Food  950 JPY
  Expenses:Other  50 JPY
  Assets:Cash
2026-02-02 * "Supermarket" #home
  Expenses:Food:Fruit  300 JPY
  Assets:Cash
`);
    const jan = householdDashboard(ledger, "2026-01-01", "2026-01-31", "JPY");
    const feb = householdDashboard(ledger, "2026-02-01", "2026-02-28", "JPY");
    const rows = spendingChanges(feb.categories, jan.categories);
    expect(rows.map(row => [row.name, row.difference])).toEqual([["Expenses:Food", -650], ["Expenses:Other", -50]]);
    expect(rows[0].tags.map(row => [row.name, row.difference, row.percent])).toEqual([["out", -950, -100], ["home", 300, null]]);
    expect(change(0.3, 0.1)).toEqual({ difference: 0.2, percent: 200 });
    expect(change(0, -50)).toEqual({ difference: 50, percent: 100 });
  });
});
