import { describe, expect, it } from "vitest";
import type { LedgerData, Transaction } from "../types";
import { carryForward, createFiscalLedger, getFiscalYearFileName } from "./fiscal";
import { format } from "./formatter";
import { addTransaction, calculateBalances, isBalanced, isHousehold, updateTransaction } from "./ledger";
import { getTxnMeta } from "./metadata";
import { parse } from "./parser";
import { renameAccount } from "./rename";
import { generateIncomeStatement } from "./reports";
import { generateConsumptionTaxReport } from "./tax";
import { householdTemplates } from "./templates";
import { monthlyDrafts, withSchedule } from "./workflows";
import {
  allocateExpense, canEditSplit, householdCategory, householdEntry, householdPath, mirrorId,
  readSplit, sameYearHousehold, splitAmounts, splitId, updateHousehold, type SplitDraft,
} from "./shared-expense";

const path = "books/household/2026.beancount";
const business = () => createFiscalLedger("books/2026.beancount", 1, "JPY");
const home = () => createFiscalLedger(path, 1, "JPY", "household");
const draft: SplitDraft = {
  total: "10001", percent: "30", basis: 'Area "12" ; 40', expense: "Expenses:Rent",
  taxCategory: "taxable_10", personal: false, payment: "Assets:OrdinaryDeposit",
  household: path, category: householdCategory("Expenses:Rent"),
};
const base: Omit<Transaction, "id"> = {
  date: "2026-02-28", flag: "*", payee: "A", narration: "February", postings: [], tags: ["office"], links: [],
  metadata: [{ postingIndex: 0, entry: ["document", '"private.pdf"'] }],
};
const source = allocateExpense(base, draft);

describe("independent fiscal ledgers", () => {
  it("keeps the JPY default and puts the household in its own fiscal series", () => {
    expect(getFiscalYearFileName(2026, "books", "household")).toBe(path);
    expect(getFiscalYearFileName(2026, "", "household")).toBe("household/2026.beancount");
    expect(isHousehold(business())).toBe(false);
    expect(business().accounts.some(a => a.name === "Income:Sales")).toBe(true);
    const book = parse(format(createFiscalLedger(path, 4, "JPY", "household")));
    expect(isHousehold(book)).toBe(true);
    expect(sameYearHousehold(book, path, 2026, 4)).toBe(true);
    expect(sameYearHousehold(book, path, 2025, 4)).toBe(false);
    expect(book.accounts.every(a => a.openDate === "2026-04-01")).toBe(true);
    const names = book.accounts.map(a => a.name);
    expect(names).toEqual(expect.arrayContaining(["Income:Salary", "Expenses:Food", "Expenses:DailyGoods", "Expenses:Medical"]));
    expect(names).not.toContain("Income:Sales");
    for (const template of householdTemplates()) {
      for (const posting of template.postings) expect(names).toContain(posting.account);
    }
    const next = parse(format(carryForward(book, 2027, 4, "JPY")));
    expect(isHousehold(next)).toBe(true);
    expect(next.accounts.every(a => a.openDate === "2027-04-01")).toBe(true);
  });
});

describe("shared household payments", () => {
  it("rounds the business share down once with exact basis points and leaves the rest at home", () => {
    expect(splitAmounts("10001", "12.50")).toEqual({ total: 10001, business: 1250, household: 8751 });
    expect(splitAmounts("100", "29")).toEqual({ total: 100, business: 29, household: 71 });
    expect(splitAmounts("9007199254740991", "99.99")?.business).toBe(9006298534815516);
    for (const total of ["", "0", "-10", "100.001", "2e3", "9007199254740992"]) expect(splitAmounts(total, "50")).toBeUndefined();
    for (const value of ["", "0", "-10", "100", "100.01", "33.333", "3e1"]) expect(splitAmounts("10000", value)).toBeUndefined();
    expect(splitAmounts("1", "99")).toBeUndefined();
  });

  it.each([true, false])("allocates one withdrawal and separate expenses (personal payment %s)", personal => {
    const payment = personal ? "Liabilities:CreditCard" : draft.payment;
    const data = { ...draft, personal, payment };
    const after = allocateExpense(base, data);
    const book = parse(format(addTransaction(business(), after)));
    const household = parse(format(updateHousehold(home(), { after })));
    const [txn] = book.transactions;
    const [mirror] = household.transactions;
    expect(readSplit(txn)).toEqual(data);
    expect(canEditSplit(txn)).toBe(true);
    expect(mirrorId(mirror)).toBe(splitId(txn));
    expect(format(household)).not.toMatch(/private\.pdf|#office|tax-category|accounting-basis/);
    for (const other of [book, household]) {
      expect(other.errors).toEqual([]);
      expect(isBalanced(other.transactions[0])).toBe(true);
    }
    expect(txn.postings.map(p => [p.account, p.amount])).toEqual(personal
      ? [["Expenses:Rent", 3000], ["Equity:OwnerContribution", -3000]]
      : [["Expenses:Rent", 3000], ["Equity:OwnerDraw", 7001], ["Assets:OrdinaryDeposit", -10001]]);
    expect(mirror.postings.map(p => [p.account, p.amount])).toEqual(personal
      ? [["Expenses:Housing", 7001], ["Equity:BusinessTransfer", 3000], ["Liabilities:CreditCard", -10001]]
      : [["Expenses:Housing", 7001], ["Equity:BusinessTransfer", -7001]]);
    const report = (l: LedgerData) => generateIncomeStatement(l, "2026-01-01", "2026-12-31", "JPY");
    expect(report(book).totalExpenses).toBe(3000);
    expect(report(household).totalExpenses).toBe(7001);
    const tax = (l: LedgerData) => generateConsumptionTaxReport(l, "2026-01-01", "2026-12-31", "JPY");
    expect(tax(book).purchases.taxable10.totalAmount).toBe(3000);
    expect(tax(household).purchases.taxable10.totalAmount).toBe(0);
    const balances = calculateBalances(carryForward(household, 2027, 1, "JPY"));
    expect(balances.some(b => b.account === "Expenses:Housing")).toBe(false);
  });

  it("edits a linked payment in place, changes payer, and deletes only its own entry", () => {
    const other = allocateExpense(base, draft);
    const ledger = updateHousehold(updateHousehold(home(), { after: other }), { after: source });
    const updated = allocateExpense({ ...source, flag: "!" }, { ...draft, percent: "25", personal: true, payment: "Assets:Bank" });
    const next = updateHousehold(parse(format(ledger)), { before: source, after: updated });
    expect(next.transactions).toHaveLength(2);
    const changed = next.transactions.find(t => mirrorId(t) === splitId(source))!;
    expect(changed.flag).toBe("!");
    expect(changed.postings[0].amount).toBe(7501);
    const remaining = updateHousehold(next, { before: updated });
    expect(remaining.transactions.map(mirrorId)).toEqual([splitId(other)]);
  });

  it("supports a standalone business entry, monthly reuse and linking later", () => {
    const single = allocateExpense({ ...base, metadata: withSchedule(base.metadata, true) }, { ...draft, household: "" });
    expect(householdPath(single)).toBe("");
    const linked = allocateExpense(single, draft);
    expect(updateHousehold(home(), { before: single, after: linked }).transactions).toHaveLength(1);
    const [month] = monthlyDrafts(parse(format(addTransaction(business(), linked))), "2026-03");
    const copy = allocateExpense({ ...base, date: month.date, metadata: withSchedule(undefined, false, month.key) }, readSplit(month.txn)!);
    expect(splitId(copy)).not.toBe(splitId(month.txn));
    expect(getTxnMeta(householdEntry(copy).metadata, "accounting-occurrence")).toBe("");
    expect(readSplit(copy)).toEqual(draft);
  });

  it("fails closed for incompatible, missing, duplicate and manually changed entries", () => {
    const ledger = updateHousehold(home(), { after: source });
    expect(() => updateHousehold(business(), { after: source })).toThrow();
    expect(() => updateHousehold(createFiscalLedger(path, 1, "USD", "household"), { after: source })).toThrow();
    expect(() => updateHousehold(home(), { before: source })).toThrow();
    expect(() => updateHousehold(ledger, { after: source })).toThrow();
    expect(() => updateHousehold(home(), { after: allocateExpense(base, { ...draft, category: "Expenses:Missing" }) })).toThrow();
    const edited = updateTransaction(ledger, ledger.transactions[0].id, { narration: "manual change" });
    expect(() => updateHousehold(edited, { before: source, after: source })).toThrow();
    expect(() => updateHousehold(edited, { before: source })).toThrow();
    expect(canEditSplit({ ...source, postings: [...source.postings, ...source.postings] })).toBe(false);
  });

  it("allows a business expense rename but prevents breaking the household link", () => {
    const businessBook = addTransaction(business(), source);
    const houseBook = updateHousehold(home(), { after: source });
    const renamed = renameAccount(businessBook, "Expenses:Rent", "Expenses:OfficeRent").ledger;
    expect(canEditSplit(renamed.transactions[0])).toBe(true);
    expect(readSplit(renamed.transactions[0])?.expense).toBe("Expenses:OfficeRent");
    expect(() => renameAccount(houseBook, "Expenses:Housing", "Expenses:Apartment")).toThrow();
    expect(() => renameAccount(businessBook, "Equity:OwnerDraw", "Equity:Draw")).toThrow();
  });
});
