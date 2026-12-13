import { expect, it } from "vitest";
import { parse } from "./parser";
import { format } from "./formatter";
import { addTransaction, removeTransaction, updateTransaction } from "./ledger";
import { getTxnMeta } from "./metadata";
import { canSaveOccurrence, formPostings, matchesMarker, monthRange, monthlyDrafts, possibleDuplicate, remainingAmount, scheduleKey, withSchedule } from "./workflows";
import { mergeRules, rememberedRules, suggestAccounts } from "./suggestions";
import { BANK_PRESETS, findBankDuplicates, importRows, parseCSV, type ParsedRow } from "./csv-import";

const source = `2024-01-01 open Assets:Bank JPY
2024-01-01 open Expenses:Other JPY
2024-01-01 open Expenses:Books JPY
2024-01-31 * "Shop" "Books" #office ^order-12
  note: "Keep"
  Expenses:Books  100 JPY
  Assets:Bank
`;

it("calculates inclusive calendar months across leap days and fiscal boundaries", () => {
  expect(monthRange("2024-03", -1)).toEqual({ start: "2024-02-01", end: "2024-02-29" });
  expect(monthRange("2024-01", -1).end).toBe("2023-12-31");
  expect(monthRange("2024-02", -12).end).toBe("2023-02-28");
  expect(() => monthRange("2024-13")).toThrow();
});

it("suggests one occurrence per month, restores the original day and preserves metadata across saves", () => {
  const doc = parse(source);
  const first = doc.transactions[0];
  const monthly = updateTransaction(doc, first.id, { metadata: withSchedule(first.metadata, true) });
  const saved = parse(format(monthly, 0));
  expect(monthlyDrafts(saved, "2024-01")).toHaveLength(0);
  const [draft] = monthlyDrafts(saved, "2024-02");
  expect(draft.date).toBe("2024-02-29");
  expect(draft.key).toBeTruthy();
  const next = addTransaction(saved, { ...draft.txn, date: draft.date, metadata: withSchedule(undefined, false, draft.key) });
  const reopened = parse(format(next, 0));
  expect(monthlyDrafts(reopened, "2024-02")).toHaveLength(0);
  expect(monthlyDrafts(reopened, "2024-03").map(d => d.date)).toEqual(["2024-03-31"]);
  const original = reopened.transactions[0];
  expect(getTxnMeta(original.metadata, scheduleKey)).toBe(draft.key);
  const stopped = updateTransaction(reopened, original.id, { metadata: withSchedule(original.metadata, false) });
  expect(monthlyDrafts(stopped, "2024-03")).toHaveLength(0);
  expect(getTxnMeta(stopped.transactions[0].metadata, "note")).toBe("Keep");
});

it("matches markers without confusing tags and links or partial IDs", () => {
  const txn = parse(source).transactions[0];
  expect(matchesMarker(txn, "#office")).toBe(true);
  expect(matchesMarker(txn, "^order-12")).toBe(true);
  expect(matchesMarker(txn, "^order-1")).toBe(false);
  expect(matchesMarker(txn, "#order-12")).toBe(false);
});

it("warns for the same payee, date, currency and total even with split expenses", () => {
  const [txn] = parse(source).transactions;
  const split = { ...txn, payee: " ＳＨＯＰ ", narration: "Changed", postings: [
    { ...txn.postings[0], amount: 40 }, { ...txn.postings[0], amount: 60 }, txn.postings[1],
  ] };
  expect(possibleDuplicate([txn], split, null)).toBe(txn);
  expect(possibleDuplicate([txn], split, txn.id)).toBeUndefined();
  expect(possibleDuplicate([txn], { ...split, date: "2024-02-01" }, null)).toBeUndefined();
  expect(possibleDuplicate([txn], { ...split, postings: split.postings.map(p => ({ ...p, currency: "USD" })) }, null)).toBeUndefined();
});

it("fills only a positive remainder in the selected currency with exact decimals", () => {
  const entry = { account: "Assets:Cash", amount: null, currency: "" };
  const left = [{ ...entry, amount: 0.1 }, entry];
  const right = [{ ...entry, amount: 0.3 }, { ...entry, amount: 123, currency: "JPY" }];
  expect(remainingAmount(left, right, 1, "USD")).toBe("0.2");
  expect(remainingAmount(left, [...right, entry], 1, "USD")).toBeUndefined();
  expect(remainingAmount(left, [{ ...entry, amount: 0.05 }], 1, "USD")).toBeUndefined();
});

const row: ParsedRow = { rowIndex: 0, date: "2024-02-02", description: "BOOKS", enabled: true, deposit: 0, withdrawal: 100, counterpartAccount: "" };
const rule = { ledger: "a.bean", bank: "Assets:Bank", currency: "JPY", description: "Books", withdrawal: true, account: "Expenses:Other" };

it("suggests only unambiguous, confirmed history for this bank and direction", () => {
  const ledger = parse(source);
  const suggest = () => suggestAccounts(ledger, [row, { ...row, description: "Shop" }, { ...row, deposit: 100, withdrawal: 0 }], rule.bank, "JPY", []);
  expect(suggest().map(r => r.counterpartAccount)).toEqual(["Expenses:Books", "Expenses:Books", ""]);
  const txn = ledger.transactions[0];
  ledger.transactions.push({ ...txn, postings: [{ ...txn.postings[0], account: rule.account }, txn.postings[1]] });
  expect(suggest()[0].counterpartAccount).toBe("");
  ledger.transactions[1].flag = "!";
  expect(suggest()[0].counterpartAccount).toBe("Expenses:Books");
});

it("prioritizes explicit literal CSV rules, replaces matching rules and rejects closed accounts", () => {
  const ledger = parse(source);
  const rules = mergeRules([rule], [{ ...rule, description: "Ｂooks", account: "Expenses:Books" }, { ...rule, description: "a.*" }]);
  expect(rules).toHaveLength(2);
  const suggest = () => suggestAccounts(ledger, [row, { ...row, description: "a.*" }, { ...row, description: "any" }], rule.bank, "JPY", rules);
  expect(suggest().map(r => r.counterpartAccount)).toEqual(["Expenses:Books", "Expenses:Other", ""]);
  expect(suggestAccounts(ledger, [row], rule.bank, "JPY", [rule])[0].counterpartAccount).toBe(rule.account);
  ledger.accounts.find(a => a.name === rule.account)!.closeDate = "2024-02-01";
  expect(suggest()[1].counterpartAccount).toBe("");
});

it("does not suggest or remember an account for a missing description, even with legacy dash rules", () => {
  const [blank, dash] = parseCSV("date,description,out,in\n2024/02/02,  ,100,\n2024/02/03,-,100,", BANK_PRESETS[0]);
  expect(blank.description).toBe("");
  const ledger = importRows(parse(source), [{ ...blank, counterpartAccount: rule.account }], rule.bank, "JPY");
  expect(findBankDuplicates(ledger, [blank], rule.bank, "JPY")).toEqual([true]);
  const rules = rememberedRules([{ ...blank, remember: true }, { ...dash, remember: true, counterpartAccount: rule.account }],
    rule.ledger, rule.bank, "JPY");
  expect(rules).toEqual([{ ...rule, description: "-" }]);
  expect(suggestAccounts(ledger, [blank], rule.bank, "JPY", [])).toEqual([blank]);
  expect(suggestAccounts(ledger, [blank], rule.bank, "JPY", rules)).toEqual([blank]);
});

it("uses signed bank postings for card refunds in both history and saved rules", () => {
  const card = BANK_PRESETS.find(p => p.id === "creditcard")!;
  const [purchase, refund] = parseCSV("date,shop,amount\n2024/02/03,Store,50\n2024/02/04,Store,-50", card);
  const selected = [{ ...purchase, counterpartAccount: "Expenses:Books" }, { ...refund, counterpartAccount: rule.account }];
  const ledger = importRows(parse(source), selected, rule.bank, "JPY");
  const rules = rememberedRules(selected.map(r => ({ ...r, remember: true })), rule.ledger, rule.bank, "JPY");
  expect(rules.map(r => r.withdrawal)).toEqual([true, false]);
  for (const choices of [[], rules.slice(0, 1), rules]) {
    expect(suggestAccounts(ledger, [purchase, refund], rule.bank, "JPY", choices).map(r => r.counterpartAccount))
      .toEqual(["Expenses:Books", "Expenses:Other"]);
  }
  const debit = { ...purchase, withdrawal: 0, deposit: -50 };
  expect(suggestAccounts(ledger, [debit], rule.bank, "JPY", rules)[0].counterpartAccount).toBe("Expenses:Books");
});

it("allows historical date corrections after a monthly source is stopped or deleted", () => {
  const original = parse(source);
  const first = original.transactions[0];
  const monthly = updateTransaction(original, first.id, { metadata: withSchedule(first.metadata, true) });
  const key = monthlyDrafts(monthly, "2024-02")[0].key;
  const occurrence = { ...first, metadata: withSchedule(undefined, false, key) };
  const february = addTransaction(monthly, { ...occurrence, date: "2024-02-29" });
  const active = addTransaction(february, { ...occurrence, date: "2024-03-31" });
  const saved = active.transactions[1];
  const period = { start: "2024-01-01", end: "2024-12-31" };
  expect(canSaveOccurrence(active, saved, undefined, "2024-02-15", period)).toBe(true);
  expect(canSaveOccurrence(active, saved, undefined, "2024-03-15", period)).toBe(false);
  expect(canSaveOccurrence(active, saved, undefined, "2024-04-15", period)).toBe(true);
  const stopped = updateTransaction(active, first.id, { metadata: withSchedule(first.metadata, false) });
  for (const ledger of [stopped, removeTransaction(active, first.id)]) {
    expect(canSaveOccurrence(ledger, saved, undefined, "2024-04-15", period)).toBe(true);
    expect(canSaveOccurrence(ledger, undefined, key, "2024-04-15", period)).toBe(false);
  }
});

it("fills the implicit side in its resolved currency when editing a foreign transaction", () => {
  const txn = parse('2024-01-01 * "Foreign"\n  Expenses:Books  4.25 USD\n  Assets:Bank\n').transactions[0];
  const [debit, credit] = formPostings(txn, false);
  expect(credit).toMatchObject({ credit: true, entry: { amount: null, amountInput: "", currency: "USD" } });
  expect(remainingAmount([credit.entry], [debit.entry], 0, "JPY")).toBe("4.25");
  expect(formPostings(txn, true)[1].entry).toMatchObject({ amount: 4.25, currency: "USD" });
  expect(txn.postings[1].currency).toBe("");
});
