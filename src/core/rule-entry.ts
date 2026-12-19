import { axiomToJSON, type Schema } from "onto-ts";
import type { AccountingSettings, Posting } from "../types";
import type { RuleAnswers } from "./rule-check";

export const JP_TAX_PREFIX = "https://github.com/takeshy/jp-tax-okf#";

export interface RuleEntry {
  date?: string;
  yen?: number;
  subject?: TaxSubject;
  year?: number;
}

export const taxSubjects = {
  Asset: "減価償却・少額資産", SharedExpense: "家事按分", Expense: "必要経費", BlueReturn: "青色申告特別控除",
};
export type TaxSubject = keyof typeof taxSubjects;

/** Route to a questionnaire only. Never treat a keyword match as a tax fact. */
export function taxSuggestion(narration: string, debits: Pick<Posting, "account">[]): TaxSubject | undefined {
  const accounts = debits.map(row => row.account);
  const text = [narration, ...accounts].join(" ").normalize("NFKC");
  if (/パソコン|ノートPC|コンピュータ|固定資産|機械装置|工具器具備品|減価償却|\b(pc|computer|laptop|macbook|equipment|depreciation|fixedassets)\b/i.test(text)) return "Asset";
  if (/家賃|地代|電気代|電気料|水道|光熱|ガス代|通信費|電話代|インターネット|家事按分|\b(rent|utilities|communication|internet|electricity|housing)\b/i.test(text)) return "SharedExpense";
  if (/経費|費用/.test(narration) || accounts.some(name => name.startsWith("Expenses:"))) return "Expense";
}

/** A single debit may suggest a purchase price. Never sum split postings or round to yen. */
export function ruleEntry(date: string, debits: (Posting & { amountInput?: string })[], currency: string): RuleEntry {
  const entry: RuleEntry = {};
  if (/^[1-9]\d{3}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
      new Date(date).toISOString().slice(0, 10) === date) entry.date = date;
  const debit = debits[0];
  if (debits.length === 1 && debit.account && (debit.currency || currency) === "JPY") {
    const raw = debit.amountInput ?? debit.exactAmount ?? String(debit.amount);
    if (/^\+?\d+(?:\.0+)?$/.test(raw) && Number.isSafeInteger(Number(raw)) && Number(raw) > 0) {
      entry.yen = Number(raw);
    }
  }
  return entry;
}

/** Match the published namespace and field types, never infer the meaning of another note's fields. */
export function initialRuleAnswers(schema: Schema, subject: string, entry?: RuleEntry, profile?: AccountingSettings["taxProfile"]): RuleAnswers {
  const answers: RuleAnswers = { values: {}, related: {} };
  if (schema.prefix !== JP_TAX_PREFIX) return answers;
  if (profile?.blueReturn !== undefined && ["Asset", "SharedExpense", "BlueReturn"].includes(subject)
      && schema.properties.get("blue_return")?.type === "boolean") answers.values.blue_return = profile.blueReturn;
  if (profile?.employees !== undefined && subject === "Asset" && schema.properties.get("employees")?.type === "integer")
    answers.values.employees = profile.employees;
  if (!entry) return answers;
  if (subject === "Asset") {
    if (entry.date && schema.properties.get("acquired_on")?.type === "date") answers.values.acquired_on = entry.date;
    if (entry.yen && schema.properties.get("acquisition_cost")?.type === "integer") answers.values.acquisition_cost = entry.yen;
  } else if (subject === "BlueReturn" && (entry.date || entry.year) && schema.properties.get("tax_year")?.type === "integer") {
    answers.values.tax_year = entry.year ?? Number(entry.date?.slice(0, 4));
  }
  return answers;
}

/** Only the direct period constraints of the Japanese bundle are used for presentation. */
export function outsideTaxPeriod(schema: Schema, concept: string, { values }: RuleAnswers): boolean {
  if (schema.prefix !== JP_TAX_PREFIX) return false;
  return schema.conceptMeta(concept).axioms.some(a => {
    const rule = axiomToJSON(a);
    if (typeof rule === "string") return false;
    if (rule.op === "hasValue" && rule.property === "tax_year" && typeof values.tax_year === "number")
      return typeof rule.value === "number" && rule.value !== values.tax_year;
    const date = values.acquired_on;
    if (rule.op !== "dataSome" || rule.property !== "acquired_on" || typeof date !== "string") return false;
    const { gte, lte } = rule.range;
    return (typeof gte === "string" && date < gte) || (typeof lte === "string" && date > lte);
  });
}

export function percentToBasisPoints(value: string): number | undefined {
  if (!/^(?:\d+|\d*\.\d{1,2})$/.test(value) || Number(value) > 100) return undefined;
  return Math.round(Number(value) * 100);
}
