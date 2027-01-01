import { describe, expect, it } from "vitest";
import { ruleEntry, initialRuleAnswers, JP_TAX_PREFIX, outsideTaxPeriod, percentToBasisPoints, taxSuggestion } from "./rule-entry";
import { evaluateRules, loadRuleBook, ruleForm } from "./rule-check";

const debit = { account: "Assets:Equipment", amount: 150000, currency: "" };
const entry = ruleEntry("2026-04-01", [debit], "JPY");

function book(prefix: string) {
  return loadRuleBook(JSON.stringify({
    format: "onto-schema/1", prefix,
    properties: {
      acquisition_cost: { type: "integer", functional: true },
      business_share_bp: { type: "integer", functional: true },
      acquired_on: { type: "date", functional: true },
      tax_year: { type: "integer", functional: true },
      blue_return: { type: "boolean", functional: true },
      employees: { type: "integer", functional: true },
    },
    concepts: {
      Asset: { properties: ["acquisition_cost", "acquired_on", "blue_return", "employees"] },
      BlueReturn: { properties: ["tax_year", "blue_return"] },
      Acquisition: { subClassOf: ["Asset"], equivalentTo: [
        { op: "dataSome", property: "acquired_on", range: { gte: "2026-04-01", lte: "2029-03-31" } },
      ] },
      Filing: { subClassOf: ["BlueReturn"], equivalentTo: [{ op: "hasValue", property: "tax_year", value: 2026 }] },
    },
  }));
}

describe("journal entry rule suggestions", () => {
  it("keeps tax periods separate from negative verdicts in exported reports", () => {
    const jp = book(JP_TAX_PREFIX);
    const report = (year: number, lang: string) => evaluateRules(ruleForm(jp, "BlueReturn", lang), {
      values: { tax_year: year }, related: {},
    }).markdown();
    expect(report(2040, "ja")).toContain("対象期間外（1件）");
    expect(report(2040, "ja")).not.toContain("Filing · refuted");
    expect(report(2040, "en")).toContain("Outside the selected period (1)");
    expect(report(2026, "en")).not.toContain("Outside the selected period");
    expect(report(2026, "en")).toContain("Filing · entailed");
  });

  it("suggests a questionnaire from the purpose or debit, without assuming eligibility", () => {
    expect(taxSuggestion("ＰＣ購入", [{ account: "Expenses:Supplies" }])).toBe("Asset");
    expect(taxSuggestion("家賃", [])).toBe("SharedExpense");
    expect(taxSuggestion("", [{ account: "Expenses:Communication" }])).toBe("SharedExpense");
    expect(taxSuggestion("", [{ account: "Expenses:Supplies" }])).toBe("Expense");
    expect(taxSuggestion("振替", [{ account: "Assets:Cash" }])).toBeUndefined();
  });
  it("converts percentages exactly, including zero and decimal values", () => {
    expect(["0", "0.01", "50", "56.78", "100.00"].map(percentToBasisPoints)).toEqual([0, 1, 5000, 5678, 10000]);
    for (const value of ["", "5000", "100.01", "-1", "0.009", "1e1"]) expect(percentToBasisPoints(value)).toBeUndefined();
  });
  it("prefills only the business percentage of the matching shared expense rule", () => {
    const share = { businessShareBp: 1325 };
    expect(initialRuleAnswers(book(JP_TAX_PREFIX), "SharedExpense", share).values).toEqual({ business_share_bp: 1325 });
    expect(initialRuleAnswers(book(JP_TAX_PREFIX), "Expense", share).values).toEqual({});
    expect(initialRuleAnswers(book("https://example.org/"), "SharedExpense", share).values).toEqual({});
  });
  it("uses explicit false and zero profile values only for the relevant Japanese rule fields", () => {
    const jp = book(JP_TAX_PREFIX);
    const profile = { blueReturn: false, employees: 0 };
    expect(initialRuleAnswers(jp, "Asset", undefined, profile).values).toEqual({ blue_return: false, employees: 0 });
    expect(initialRuleAnswers(jp, "BlueReturn", { year: 2027 }, profile).values).toEqual({ blue_return: false, tax_year: 2027 });
    expect(initialRuleAnswers(book("https://example.org/other#"), "Asset", entry, profile).values).toEqual({});
  });
  it("separates only known periods, using inclusive endpoints", () => {
    const jp = book(JP_TAX_PREFIX);
    const outside = (date?: string) => outsideTaxPeriod(jp, "Acquisition", initialRuleAnswers(jp, "Asset", { date }));
    expect([undefined, "2026-03-31", "2026-04-01", "2029-03-31", "2029-04-01"].map(outside))
      .toEqual([false, true, false, false, true]);
    const answers = initialRuleAnswers(jp, "BlueReturn", { year: 2027 });
    expect(outsideTaxPeriod(jp, "Filing", answers)).toBe(true);
    expect(outsideTaxPeriod(book("https://example.org/other#"), "Filing", answers)).toBe(false);
  });
  it("uses the current single yen debit, including edits", () => {
    expect(entry).toEqual({ date: "2026-04-01", yen: 150000 });
    expect(ruleEntry("", [{ ...debit, amountInput: "123.00", currency: "JPY" }], "USD")).toEqual({ yen: 123 });
  });
  it("leaves split, incomplete, foreign and inexact amounts unanswered", () => {
    expect(ruleEntry("", [debit, debit], "JPY")).toEqual({});
    expect(ruleEntry("", [{ ...debit, account: "" }], "JPY")).toEqual({});
    expect(ruleEntry("", [debit], "USD")).toEqual({});
    expect(ruleEntry("", [{ ...debit, currency: "USD" }], "JPY")).toEqual({});
    for (const amountInput of ["", "0", "-20", "100.000000000000001", "9007199254740992"]) {
      expect(ruleEntry("2026-02-30", [{ ...debit, amountInput }], "JPY")).toEqual({});
    }
  });
  it("only supplies relevant facts to the published subject, without assuming eligibility", () => {
    const jp = book(JP_TAX_PREFIX);
    expect(initialRuleAnswers(jp, "Asset", entry).values).toEqual({ acquired_on: "2026-04-01", acquisition_cost: 150000 });
    expect(initialRuleAnswers(jp, "BlueReturn", entry).values).toEqual({ tax_year: 2026 });
    expect(initialRuleAnswers(jp, "Expense", entry).values).toEqual({});
    expect(initialRuleAnswers(jp, "Asset").values).toEqual({});
    expect(initialRuleAnswers(book("https://example.org/other#"), "Asset", entry).values).toEqual({});
  });
});
